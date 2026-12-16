#!/usr/bin/env node

import * as fs from 'node:fs';
import * as path from 'node:path';

const source = path.resolve('.next/static');
const destination = path.resolve('.open-next/assets/_next/static');
const assetsRoot = path.resolve('.open-next/assets');
const preservedSource = process.env.PREVIOUS_NEXT_STATIC_DIR
  ? path.resolve(process.env.PREVIOUS_NEXT_STATIC_DIR)
  : null;

function listFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(root, entry.name);
    return entry.isDirectory() ? listFiles(absolute) : entry.isFile() ? [absolute] : [];
  });
}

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

    if (fs.existsSync(target)) {
      if (!fs.statSync(target).isFile() || !fs.readFileSync(target).equals(fs.readFileSync(file))) {
        conflicts.push(relative);
      } else {
        identical += 1;
      }
      continue;
    }

    fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
    copied += 1;
  }

  if (conflicts.length > 0) {
    throw new Error(label + ' static assets collide with different contents: ' + JSON.stringify(conflicts));
  }

  return { files: files.length, copied, identical };
}

if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
  throw new Error('Next.js build output .next/static is missing; refusing Worker deployment');
}
if (!fs.existsSync(assetsRoot) || !fs.statSync(assetsRoot).isDirectory()) {
  throw new Error('OpenNext Worker asset directory .open-next/assets is missing; refusing Worker deployment');
}

fs.mkdirSync(destination, { recursive: true });
const current = mergeStaticTree(source, 'Current build');
const preserved = preservedSource ? mergeStaticTree(preservedSource, 'Previous production') : null;

const htmlFiles = listFiles(assetsRoot).filter((file) => file.endsWith('.html'));
const referenced = new Set();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  for (const match of html.matchAll(/["']([^"'\\s]*\\/_next\\/static\\/[^"'\\s]+\\.(?:js|css)(?:\\?[^"'\\s]*)?)["']/g)) {
    const url = new URL(match[1], 'https://mudaala.store');
    if (url.origin !== 'https://mudaala.store') {
      throw new Error('Unexpected external Next.js asset origin in ' + path.relative(assetsRoot, file));
    }
    const relative = url.pathname.replace(/^\\/_next\\/static\\//, '');
    const target = path.resolve(destination, relative);
    if (!target.startsWith(destination + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      throw new Error('Prerendered HTML references a missing Next.js asset: ' + url.pathname);
    }
    referenced.add(url.pathname);
  }
}

const allStaticFiles = listFiles(destination);
console.log(JSON.stringify({
  nextStaticAssets: 'staged',
  currentBuildFiles: current.files,
  previousProductionFiles: preserved?.files ?? 0,
  copiedFiles: current.copied + (preserved?.copied ?? 0),
  identicalFiles: current.identical + (preserved?.identical ?? 0),
  totalStagedFiles: allStaticFiles.length,
  prerenderedHtmlFiles: htmlFiles.length,
  verifiedHtmlAssetReferences: referenced.size,
}));
