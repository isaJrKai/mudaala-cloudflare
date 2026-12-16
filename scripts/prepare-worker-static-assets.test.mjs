import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'prepare-worker-static-assets.mjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mudaala-static-assets-'));
  const current = path.join(root, '.next', 'static');
  const assets = path.join(root, '.open-next', 'assets');
  const previous = path.join(root, 'previous-static');
  fs.mkdirSync(path.join(current, 'chunks'), { recursive: true });
  fs.mkdirSync(assets, { recursive: true });
  fs.mkdirSync(path.join(root, '.next', 'server', 'app'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.next', 'server', 'app', 'page_client-reference-manifest.js'),
    'const clientChunk = "static/chunks/current.js";'
  );
  fs.mkdirSync(path.join(previous, 'chunks'), { recursive: true });
  fs.writeFileSync(path.join(current, 'chunks', 'current.js'), 'current-build');
  fs.writeFileSync(path.join(previous, 'chunks', 'previous.js'), 'previous-production');
  return { root, current, assets, previous };
}

test('stages current and previous content-hashed chunks into one Worker asset set', () => {
  const f = fixture();
  try {
    const result = spawnSync(process.execPath, [script], {
      cwd: f.root,
      env: { ...process.env, PREVIOUS_NEXT_STATIC_DIR: f.previous },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const destination = path.join(f.assets, '_next', 'static', 'chunks');
    assert.equal(fs.readFileSync(path.join(destination, 'current.js'), 'utf8'), 'current-build');
    assert.equal(fs.readFileSync(path.join(destination, 'previous.js'), 'utf8'), 'previous-production');
    assert.match(result.stdout, /"previousProductionFiles":1/);
    assert.match(result.stdout, /"totalStagedFiles":2/);
    assert.match(result.stdout, /"clientReferenceManifests":1/);
    assert.match(result.stdout, /"manifestAssetReferences":1/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('refuses a same-path asset collision with different bytes', () => {
  const f = fixture();
  try {
    fs.writeFileSync(path.join(f.current, 'chunks', 'shared.js'), 'new-bytes');
    fs.writeFileSync(path.join(f.previous, 'chunks', 'shared.js'), 'old-bytes');
    const result = spawnSync(process.execPath, [script], {
      cwd: f.root,
      env: { ...process.env, PREVIOUS_NEXT_STATIC_DIR: f.previous },
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /collide with different contents/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
