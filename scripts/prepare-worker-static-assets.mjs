#!/usr/bin/env node

// OpenNext normally stages Next.js static bundles in the Worker asset
// directory. Copy the canonical Next build output explicitly before Wrangler
// uploads assets, then fail the release build if any bundle is still absent.
import * as fs from 'node:fs';
import * as path from 'node:path';

const source = path.resolve('.next/static');
const destination = path.resolve('.open-next/assets/_next/static');
const assetsRoot = path.resolve('.open-next/assets');

function listFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(root, entry.name);
    return entry.isDirectory() ? listFiles(absolute) : entry.isFile() ? [absolute] : [];
  });
}

if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
  throw new Error('Next.js build output .next/static is missing; refusing Worker deployment');
}
if (!fs.existsSync(assetsRoot) || !fs.statSync(assetsRoot).isDirectory()) {
  throw new Error('OpenNext Worker asset directory .open-next/assets is missing; refusing Worker deployment');
}

fs.mkdirSync(destination, { recursive: true });
fs.cpSync(source, destination, { recursive: true, force: true });

const sourceFiles = listFiles(source);
const missing = sourceFiles.filter((file) => {
  const relative = path.relative(source, file);
  return !fs.existsSync(path.join(destination, relative));
});

if (sourceFiles.length === 0 || missing.length > 0) {
  throw new Error('Next.js static bundle staging is incomplete: ' + JSON.stringify({
    sourceFiles: sourceFiles.length,
    missing: missing.map((file) => path.relative(source, file)),
  }));
}

// Check every prerendered HTML document as a second, independent guard: every
// local Next.js JS/CSS URL it emits must resolve inside the Worker asset tree.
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

console.log(JSON.stringify({
  nextStaticAssets: 'staged',
  copiedFiles: sourceFiles.length,
  prerenderedHtmlFiles: htmlFiles.length,
  verifiedHtmlAssetReferences: referenced.size,
}));
