#!/usr/bin/env node

import * as fs from 'node:fs';
import * as path from 'node:path';

const source = path.resolve('.next/static');
const destination = path.resolve('.open-next/assets/_next/static');
const assetsRoot = path.resolve('.open-next/assets');
const nextRoot = path.resolve('.next');
const appServerRoot = path.resolve('.next/server/app');

const preservedSource = process.env.PREVIOUS_NEXT_STATIC_DIR
  ? path.resolve(process.env.PREVIOUS_NEXT_STATIC_DIR)
  : null;

function mergeStaticTree(from, label) {
  if (!fs.existsSync(from) || !fs.statSync(from).isDirectory()) {
    throw new Error(label + ' Next.js static directory is missing: ' + from);
  }
  const files = listFiles(from);
  if (files.length === 0) throw new Error(label + ' Next.js static directory is empty');

  let copied = 0;
  let identical = 0;
  const conflicts = [];
  for (const file of files) {
    const relative = path.relative(from, file);
    const target = path.resolve(destination, relative);
    if (!target.startsWith(destination + path.sep)) {
      throw new Error('Static asset path escaped destination: ' + relative);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      // COPYFILE_EXCL creates the destination atomically and never overwrites it.
      fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
      copied += 1;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;

      // Read the already-existing file through a no-follow descriptor. This
      // avoids a check-then-open race and refuses symlinks or non-file targets.
      const descriptor = fs.openSync(
        target,
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
      );
      let existing;
      try {
        if (!fs.fstatSync(descriptor).isFile()) {
          throw new Error('Existing static asset target is not a regular file: ' + relative);
        }
        existing = fs.readFileSync(descriptor);
      } finally {
        fs.closeSync(descriptor);
      }

      if (!existing.equals(fs.readFileSync(file))) conflicts.push(relative);
      else identical += 1;
    }
  }
  if (conflicts.length > 0) {
    throw new Error(label + ' static assets collide with different contents: ' + JSON.stringify(conflicts));
  }
  return { files: files.length, copied, identical };
}

function listFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(root, entry.name);
    return entry.isDirectory() ? listFiles(absolute) : entry.isFile() ? [absolute] : [];
  });
}

function collectManifestAssetReferences(manifestFile) {
  const body = fs.readFileSync(manifestFile, 'utf8');
  const references = new Set();
  const pattern = /(?:\/_next\/)?static\/(?:chunks|css|media)\/[^"'\s\\<>]+?\.(?:js|css|woff2?|ttf|otf|eot|png|jpe?g|svg|webp|avif)(?:\?[^"'\s\\<>]*)?/g;

  for (const match of body.matchAll(pattern)) {
    const withoutQuery = match[0].split(/[?#]/, 1)[0];
    let decoded;
    try {
      decoded = decodeURIComponent(withoutQuery);
    } catch {
      decoded = withoutQuery;
    }
    const relative = decoded
      .replace(/^\/+/, '')
      .replace(/^_next\//, '');
    if (relative.startsWith('static/')) references.add(relative);
  }
  return references;
}

if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
  throw new Error('Next.js build output .next/static is missing; refusing Worker deployment');
}
if (!fs.existsSync(assetsRoot) || !fs.statSync(assetsRoot).isDirectory()) {
  throw new Error('OpenNext Worker asset directory .open-next/assets is missing; refusing Worker deployment');
}
if (!fs.existsSync(appServerRoot) || !fs.statSync(appServerRoot).isDirectory()) {
  throw new Error('Next.js App Router server output is missing; refusing Worker deployment');
}

const appFiles = listFiles(appServerRoot);
const clientReferenceManifests = appFiles.filter((file) =>
  file.endsWith('_client-reference-manifest.js') ||
  file.endsWith('_client-reference-manifest.json')
);
if (clientReferenceManifests.length === 0) {
  throw new Error('Next.js client-reference manifests were not found; refusing Worker deployment');
}

const nextFiles = listFiles(nextRoot);
const additionalManifests = nextFiles.filter((file) => {
  const name = path.basename(file);
  return name === 'react-loadable-manifest.json' || name === 'build-manifest.json';
});
const manifestFiles = [...new Set([...clientReferenceManifests, ...additionalManifests])];
const manifestReferences = new Map();

for (const manifestFile of manifestFiles) {
  for (const reference of collectManifestAssetReferences(manifestFile)) {
    if (!manifestReferences.has(reference)) {
      manifestReferences.set(reference, path.relative(nextRoot, manifestFile));
    }
  }
}
if (manifestReferences.size === 0) {
  throw new Error('Next.js client-reference manifests contained no browser asset references; refusing Worker deployment');
}

fs.mkdirSync(destination, { recursive: true });
const currentAssets = mergeStaticTree(source, 'Current build');
const previousAssets = preservedSource ? mergeStaticTree(preservedSource, 'Previous production') : null;

const sourceFiles = listFiles(source);
const missingCopies = sourceFiles.filter((file) => {
  const relative = path.relative(source, file);
  return !fs.existsSync(path.join(destination, relative));
});

const missingManifestAssets = [];
for (const [reference, manifest] of manifestReferences) {
  // Manifest paths are rooted at /_next and therefore begin with "static/".
  // The source directory already is .next/static, so strip that prefix once.
  let assetRelative = reference;
  if (assetRelative.startsWith('static/')) assetRelative = assetRelative.slice('static/'.length);
  const sourceFile = path.resolve(source, assetRelative);
  const destinationFile = path.resolve(destination, assetRelative);
  if (!sourceFile.startsWith(source + path.sep) || !fs.existsSync(sourceFile) ||
      !fs.statSync(sourceFile).isFile()) {
    missingManifestAssets.push({ reference, manifest, missingFrom: 'next-static' });
    continue;
  }
  if (!destinationFile.startsWith(destination + path.sep) || !fs.existsSync(destinationFile) ||
      !fs.statSync(destinationFile).isFile()) {
    missingManifestAssets.push({ reference, manifest, missingFrom: 'worker-assets' });
  }
}

if (sourceFiles.length === 0 || missingCopies.length > 0 || missingManifestAssets.length > 0) {
  throw new Error('Next.js static bundle staging is incomplete: ' + JSON.stringify({
    sourceFiles: sourceFiles.length,
    missingCopies: missingCopies.map((file) => path.relative(source, file)),
    manifestFiles: manifestFiles.map((file) => path.relative(nextRoot, file)),
    manifestAssetReferences: manifestReferences.size,
    missingManifestAssets,
  }));
}

const htmlFiles = listFiles(assetsRoot).filter((file) => file.endsWith('.html'));
const htmlReferences = new Set();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  for (const match of html.matchAll(/["']([^"'\s]*\/_next\/static\/[^"'\s]+\.(?:js|css)(?:\?[^"'\s]*)?)["']/g)) {
    const url = new URL(match[1], 'https://mudaala.store');
    if (url.origin !== 'https://mudaala.store') {
      throw new Error('Unexpected external Next.js asset origin in ' + path.relative(assetsRoot, file));
    }
    const relative = url.pathname.replace(/^\/_next\/static\//, '');
    const target = path.resolve(destination, relative);
    if (!target.startsWith(destination + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      throw new Error('Prerendered HTML references a missing Next.js asset: ' + url.pathname);
    }
    htmlReferences.add(relative);
  }
}

console.log(JSON.stringify({
  nextStaticAssets: 'staged',
  currentBuildFiles: currentAssets.files,
  previousProductionFiles: previousAssets?.files ?? 0,
  copiedFiles: currentAssets.copied + (previousAssets?.copied ?? 0),
  identicalFiles: currentAssets.identical + (previousAssets?.identical ?? 0),
  totalStagedFiles: listFiles(destination).length,
  clientReferenceManifests: clientReferenceManifests.length,
  additionalManifests: additionalManifests.length,
  manifestAssetReferences: manifestReferences.size,
  prerenderedHtmlFiles: htmlFiles.length,
  verifiedHtmlAssetReferences: htmlReferences.size,
}));
