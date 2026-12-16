#!/usr/bin/env node

// Verify every Next.js JavaScript/CSS bundle referenced by the live homepage.
// Production deployments can briefly serve HTML and assets from different
// Worker versions while a new deployment propagates. Retry only failed asset
// requests for a bounded window; persistent failures remain release-blocking.

const fs = process.getBuiltinModule('node:fs');
const path = process.getBuiltinModule('node:path');

const base = new URL(process.env.APP_URL || 'https://mudaala.store');
const allowedOrigins = new Set([
  'https://mudaala.store',
  'http://127.0.0.1:8791',
  'http://localhost:3000',
]);
if (!allowedOrigins.has(base.origin) || base.pathname !== '/' || base.search || base.hash) {
  throw new Error('Asset verifier APP_URL must be the production host or an explicitly allowed local test host');
}
const staticRoot = process.env.ASSET_VERIFY_STATIC_ROOT
  ? path.resolve(process.env.ASSET_VERIFY_STATIC_ROOT)
  : null;
const maxAttempts = Number.parseInt(process.env.ASSET_VERIFY_ATTEMPTS || '1', 10);
const retryDelayMs = Number.parseInt(process.env.ASSET_VERIFY_DELAY_MS || '2000', 10);

if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 180) {
  throw new Error('ASSET_VERIFY_ATTEMPTS must be an integer between 1 and 180');
}
if (!Number.isInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 10000) {
  throw new Error('ASSET_VERIFY_DELAY_MS must be an integer between 0 and 10000');
}

const requestHeaders = {
  accept: 'text/html,application/xhtml+xml',
  'cache-control': 'no-cache, no-store',
  pragma: 'no-cache',
};

async function readHomepage() {
  const response = await fetch(base, { cache: 'no-store', headers: requestHeaders });
  const html = await response.text();
  if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
    throw new Error('Homepage HTML check failed: HTTP ' + response.status);
  }
  return html;
}

function listFiles(root) {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error('Static asset verification directory is missing: ' + root);
  }
  return fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const absolute = path.join(root, entry.name);
    return entry.isDirectory() ? listFiles(absolute) : entry.isFile() ? [absolute] : [];
  });
}

function extractAssets(html) {
  const references = new Set(
    [...html.matchAll(/["']([^"'\s]*\/_next\/static\/[^"'\s]+\.(?:js|css)(?:\?[^"'\s]*)?)["']/g)]
      .map(match => match[1].replace(/&amp;/g, '&')),
  );

  // Homepage HTML does not expose lazy-loaded chunks. Verify the complete
  // staged JS/CSS set too, especially during the compatibility bridge rollout.
  if (staticRoot) {
    for (const file of listFiles(staticRoot)) {
      const extension = path.extname(file).toLowerCase();
      if (extension !== '.js' && extension !== '.css') continue;
      const relative = path.relative(staticRoot, file).split(path.sep).join('/');
      references.add('/_next/static/' + relative);
    }
  }

  const assets = [...references].map(reference => {
    const url = new URL(reference, base);
    if (url.origin !== base.origin) {
      throw new Error('Next.js asset has an unexpected origin: ' + url.origin);
    }
    const pathname = url.pathname.toLowerCase();
    const type = pathname.endsWith('.css') ? 'css' : pathname.endsWith('.js') ? 'js' : null;
    if (!type) throw new Error('Unsupported Next.js asset reference: ' + reference);
    return { reference, url, type };
  });

  const scripts = assets.filter(asset => asset.type === 'js');
  const styles = assets.filter(asset => asset.type === 'css');
  if (scripts.length === 0 || styles.length === 0) {
    throw new Error('Homepage did not expose both Next.js JS and CSS assets (JS=' + scripts.length + ', CSS=' + styles.length + ')');
  }
  return assets;
}
async function checkAsset(asset) {
  try {
    const response = await fetch(asset.url, {
      cache: 'no-store',
      headers: {
        accept: asset.type === 'css' ? 'text/css,*/*;q=0.1' : '*/*',
        'cache-control': 'no-cache, no-store',
        pragma: 'no-cache',
      },
    });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const correctType = asset.type === 'css'
      ? contentType.includes('text/css')
      : contentType.includes('javascript');
    if (!response.ok || !correctType) {
      return {
        reference: asset.reference,
        status: response.status,
        contentType: contentType || 'missing',
        expected: asset.type === 'css' ? 'text/css' : 'javascript',
        cfRay: response.headers.get('cf-ray') || null,
      };
    }
    return null;
  } catch (error) {
    return {
      reference: asset.reference,
      reason: error instanceof Error ? error.message : String(error),
      expected: asset.type === 'css' ? 'text/css' : 'javascript',
    };
  }
}

async function main() {
  const verified = new Set();
  let failures = [];
  let checkedAssets = 0;
  let previousAssetSet = null;
  let lastAssets = [];
  let attemptsUsed = 0;
  let hadFailures = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attemptsUsed = attempt;
    let assets;
    let assetSetChanged = false;

    try {
      // Re-fetch HTML on every attempt because a request can still reach an
      // older Worker while Cloudflare is propagating the bridge deployment.
      const html = await readHomepage();
      assets = extractAssets(html);
      lastAssets = assets;
      checkedAssets = assets.length;
      const assetSet = assets.map(asset => asset.reference).sort().join('\n');
      assetSetChanged = previousAssetSet !== null && previousAssetSet !== assetSet;
      previousAssetSet = assetSet;
      if (assetSetChanged) hadFailures = true;
    } catch (error) {
      failures = [{
        stage: 'homepage',
        reason: error instanceof Error ? error.message : String(error),
      }];
      hadFailures = true;
      console.log(JSON.stringify({
        attempt,
        maxAttempts,
        checkedAssets,
        attemptedAssets: 0,
        passedAssets: verified.size,
        failedAssets: failures.length,
        assetSetChanged,
        failures,
      }));
      if (attempt < maxAttempts && retryDelayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, retryDelayMs));
      }
      continue;
    }

    // Successful assets are remembered. During propagation, usually only the
    // small set of newly introduced chunks is missing at an old edge. Retrying
    // those files avoids thousands of redundant requests across a long window.
    const pendingAssets = assets.filter(asset => !verified.has(asset.reference));
    const pendingResults = await Promise.all(pendingAssets.map(async asset => ({
      asset,
      failure: await checkAsset(asset),
    })));

    failures = [];
    for (const result of pendingResults) {
      if (result.failure) failures.push(result.failure);
      else verified.add(result.asset.reference);
    }

    let attemptedAssets = pendingAssets.length;
    let finalSweep = false;

    if (failures.length === 0 && hadFailures) {
      // Once the edge starts serving all new files, perform one complete sweep
      // to ensure the whole asset set is available together before promotion.
      finalSweep = true;
      const fullResults = await Promise.all(assets.map(async asset => ({
        asset,
        failure: await checkAsset(asset),
      })));
      attemptedAssets += assets.length;
      failures = fullResults.filter(result => result.failure).map(result => result.failure);
      for (const result of fullResults) {
        if (result.failure) verified.delete(result.asset.reference);
        else verified.add(result.asset.reference);
      }
    }

    const passedAssets = assets.filter(asset => verified.has(asset.reference)).length;
    console.log(JSON.stringify({
      attempt,
      maxAttempts,
      checkedAssets,
      attemptedAssets,
      passedAssets,
      failedAssets: failures.length,
      assetSetChanged,
      finalSweep,
      failures,
    }));

    if (failures.length === 0 && lastAssets.every(asset => verified.has(asset.reference))) {
      break;
    }

    hadFailures = true;
    if (attempt < maxAttempts && retryDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }

  if (failures.length > 0 || lastAssets.some(asset => !verified.has(asset.reference))) {
    throw new Error('Deployed Next.js HTML/assets did not converge after ' + attemptsUsed + ' attempts: ' +
      JSON.stringify(failures));
  }

  console.log(JSON.stringify({
    nextJsAssets: 'pass',
    checkedAssets,
    attempts: attemptsUsed,
  }));
}
main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
