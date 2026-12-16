import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('retries only missing assets and completes a full sweep after propagation', async () => {
  let homepageRequests = 0;
  let javascriptRequests = 0;
  let cssRequests = 0;

  const server = http.createServer((request, response) => {
    if (request.url === '/') {
      homepageRequests += 1;
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(
        '<script src="/_next/static/chunks/app.js"></script>' +
        '<link rel="stylesheet" href="/_next/static/css/app.css">',
      );
      return;
    }

    if (request.url === '/_next/static/chunks/app.js') {
      javascriptRequests += 1;
      if (javascriptRequests < 3) {
        response.writeHead(404);
        response.end('not propagated');
        return;
      }
      response.writeHead(200, { 'content-type': 'application/javascript' });
      response.end('window.appReady = true;');
      return;
    }

    if (request.url === '/_next/static/css/app.css') {
      cssRequests += 1;
      response.writeHead(200, { 'content-type': 'text/css' });
      response.end('body { color: black; }');
      return;
    }

    response.writeHead(404);
    response.end('not found');
  });

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mudaala-asset-verifier-'));
  const staticRoot = path.join(root, 'static');
  fs.mkdirSync(path.join(staticRoot, 'chunks'), { recursive: true });
  fs.mkdirSync(path.join(staticRoot, 'css'), { recursive: true });
  fs.writeFileSync(path.join(staticRoot, 'chunks', 'app.js'), 'window.appReady = true;');
  fs.writeFileSync(path.join(staticRoot, 'css', 'app.css'), 'body { color: black; }');

  try {
    server.listen(8791, '127.0.0.1');
    await once(server, 'listening');

    const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'verify-next-static-assets.cjs');
    const child = spawn(process.execPath, [script], {
      cwd: root,
      env: {
        ...process.env,
        APP_URL: 'http://127.0.0.1:8791',
        ASSET_VERIFY_STATIC_ROOT: staticRoot,
        ASSET_VERIFY_ATTEMPTS: '180',
        ASSET_VERIFY_DELAY_MS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const [exitCode] = await once(child, 'close');

    assert.equal(exitCode, 0, stderr || stdout);
    assert.match(stdout, /"nextJsAssets":"pass"/);
    assert.match(stdout, /"attempts":3/);
    assert.equal(homepageRequests, 3);
    assert.equal(javascriptRequests, 4);
    assert.equal(cssRequests, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
