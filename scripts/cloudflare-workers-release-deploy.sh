#!/usr/bin/env bash
set -euo pipefail

ROOT="$PWD"
RELEASE_ROOT="$ROOT/.mudaala-worker-release"
PREVIOUS_WORKTREE="$RELEASE_ROOT/previous"
APP_URL="https://mudaala.store"
WORKER_NAME="mudaala-cloudflare"
export CLOUDFLARE_ACCOUNT_ID="7d45a3db16c2ce332bf146d34eb01687"

if [[ ! -s "$RELEASE_ROOT/current-source-sha.txt" ||
      ! -s "$RELEASE_ROOT/previous-source-sha.txt" ||
      ! -d "$PREVIOUS_WORKTREE/.open-next/assets/_next/static" ||
      ! -d ".open-next/assets/_next/static" ]]; then
  echo "Release artifacts are incomplete; refusing production deployment." >&2
  exit 1
fi

rollback_required=0
on_exit() {
  status=$?
  trap - EXIT
  if [[ "$status" -ne 0 && "$rollback_required" -eq 1 ]]; then
    echo "[release-deploy] Verification failed; rolling back to the preceding verified Worker version." >&2
    npx wrangler@4.148.0 rollback --name "$WORKER_NAME" --message "Mudaala guarded release failed post-deploy verification" || true
  fi
  exit "$status"
}
trap on_exit EXIT

echo "[release-deploy] Verifying required Worker secret names without reading values."
secrets_json="$(npx wrangler@4.148.0 secret list --name "$WORKER_NAME" --format json)"
printf '%s' "$secrets_json" | node -e '
  let raw = "";
  process.stdin.on("data", chunk => raw += chunk);
  process.stdin.on("end", () => {
    let secrets;
    try { secrets = JSON.parse(raw); }
    catch { console.error("Could not parse Worker secret names; refusing production deployment."); process.exit(1); }
    const required = ["OPENAI_MODERATION_API_KEY", "SETTINGS_ENCRYPTION_KEY"];
    const missing = required.filter(name => !Array.isArray(secrets) || !secrets.some(secret => secret.name === name));
    if (missing.length) {
      console.error("Required Worker secrets are absent: " + missing.join(", "));
      process.exit(1);
    }
    console.log("Required production secret names are present; values were not retrieved.");
  });
'

health_check() {
  local label="$1"
  local body
  body="$(curl --fail --silent --show-error --retry 3 --retry-delay 2 --retry-connrefused "$APP_URL/api/health")"
  printf '%s' "$body" | node -e '
    const label = process.argv[1];
    let raw = "";
    process.stdin.on("data", chunk => raw += chunk);
    process.stdin.on("end", () => {
      let health;
      try { health = JSON.parse(raw); }
      catch { console.error(label + " health response was not valid JSON"); process.exit(1); }
      console.log(JSON.stringify({ stage: label, app: health.app, database: health.database, ok: health.ok, time: health.time }));
      if (health.ok !== true || health.app !== "up" || health.database !== "up") process.exit(1);
    });
  ' "$label"
}

echo "[release-deploy] Deploying compatibility bridge with previous app code and both asset generations."
rollback_required=1
(
  cd "$PREVIOUS_WORKTREE"
  CLOUDFLARE_ACCOUNT_ID="$CLOUDFLARE_ACCOUNT_ID" npx wrangler@4.148.0 deploy --config wrangler.jsonc
)

health_check "compatibility-bridge"
APP_URL="$APP_URL" \
  ASSET_VERIFY_STATIC_ROOT="$PREVIOUS_WORKTREE/.open-next/assets/_next/static" \
  ASSET_VERIFY_ATTEMPTS=180 ASSET_VERIFY_DELAY_MS=2000 \
  node scripts/verify-next-static-assets.cjs

echo "[release-deploy] Deploying current Mudaala Worker."
CLOUDFLARE_ACCOUNT_ID="$CLOUDFLARE_ACCOUNT_ID" npx wrangler@4.148.0 deploy --config wrangler.jsonc

health_check "current-worker"
APP_URL="$APP_URL" ASSET_VERIFY_STATIC_ROOT="$ROOT/.open-next/assets/_next/static" \
  ASSET_VERIFY_ATTEMPTS=30 ASSET_VERIFY_DELAY_MS=2000 \
  node scripts/verify-next-static-assets.cjs

echo "[release-deploy] Verifying cookie-bearing auth response is uncached and safe."
APP_URL="$APP_URL" node --input-type=module <<'NODE'
import { randomUUID } from 'node:crypto';

const base = process.env.APP_URL;
for (let attempt = 0; attempt < 2; attempt += 1) {
  const nonce = randomUUID();
  const url = new URL('/api/auth/me', base);
  url.searchParams.set('_release_probe', nonce);
  const response = await fetch(url, {
    cache: 'no-store',
    headers: {
      cookie: `mudaala_session=invalid-${nonce}`,
      'cache-control': 'no-cache, no-store',
      pragma: 'no-cache',
    },
  });
  const body = await response.text();
  let payload;
  try { payload = JSON.parse(body); }
  catch { console.error(JSON.stringify({ cookieBearingAuth: 'fail', status: response.status, reason: 'invalid_json' })); process.exit(1); }
  const cacheControl = response.headers.get('cache-control') || '';
  const vary = response.headers.get('vary') || '';
  const diagnostic = {
    attempt: attempt + 1,
    status: response.status,
    userType: payload.user === null ? 'null' : typeof payload.user,
    cacheControl,
    vary,
  };
  if (!response.ok || payload.user !== null || !/no-store/i.test(cacheControl) ||
      !vary.toLowerCase().split(',').map(value => value.trim()).includes('cookie')) {
    console.error(JSON.stringify({ cookieBearingAuth: 'fail', ...diagnostic }));
    process.exit(1);
  }
  console.log(JSON.stringify({ cookieBearingAuth: 'ok', ...diagnostic }));
}
NODE

echo "[release-deploy] Verifying canonical and legacy host behaviour."
node --input-type=module <<'NODE'
const legacyBase = 'https://mudaala-cloudflare.kaisoisaac.workers.dev';
const navigationHeaders = {
  accept: 'text/html,application/xhtml+xml',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-dest': 'document',
};

for (const path of ['/', '/some/legacy/page?release_probe=workers-dev']) {
  const response = await fetch(new URL(path, legacyBase), {
    headers: navigationHeaders,
    cache: 'no-store',
    redirect: 'manual',
  });
  const body = await response.text();
  const contentType = response.headers.get('content-type') || '';
  const robots = response.headers.get('x-robots-tag') || '';
  if (response.status !== 200 || !contentType.includes('text/html') ||
      !body.includes('<h1 id="page-title">Mudaala has moved.</h1>') ||
      !body.includes('href="https://mudaala.store/"') ||
      !/noindex/i.test(robots) || response.headers.has('location')) {
    console.error(JSON.stringify({ path, status: response.status, contentType, robots }));
    process.exit(1);
  }
}

const assetPaths = ['/logo.svg', '/favicon.svg', '/apple-touch-icon.png', '/manifest.webmanifest', '/sw.js'];
for (const path of assetPaths) {
  const legacyAsset = await fetch(new URL(path, legacyBase), {
    headers: { accept: '*/*', 'sec-fetch-dest': 'empty' },
    cache: 'no-store',
  });
  if (legacyAsset.status !== 410 || !/no-store/i.test(legacyAsset.headers.get('cache-control') || '')) {
    console.error(JSON.stringify({ legacyAsset: 'fail', path, status: legacyAsset.status }));
    process.exit(1);
  }
}
for (const path of assetPaths) {
  const canonicalAsset = await fetch(new URL(path, 'https://mudaala.store'), {
    headers: { accept: '*/*', 'sec-fetch-dest': 'empty' },
    cache: 'no-store',
  });
  if (!canonicalAsset.ok || !(canonicalAsset.headers.get('content-type') || '').length) {
    console.error(JSON.stringify({ canonicalAsset: 'fail', path, status: canonicalAsset.status }));
    process.exit(1);
  }
}
const legacyApi = await fetch(new URL('/api/health', legacyBase), {
  headers: { accept: 'application/json' },
  cache: 'no-store',
});
const legacyPayload = await legacyApi.json().catch(() => null);
if (legacyApi.status !== 410 || !String(legacyPayload?.error || '').includes('mudaala.store')) {
  console.error(JSON.stringify({ legacyApi: 'fail', status: legacyApi.status }));
  process.exit(1);
}
const canonical = await fetch('https://mudaala.store/', {
  headers: navigationHeaders,
  cache: 'no-store',
  redirect: 'manual',
});
const canonicalBody = await canonical.text();
if (canonical.status !== 200 || canonicalBody.includes('<h1 id="page-title">Mudaala has moved.</h1>')) {
  console.error(JSON.stringify({ canonicalHomepage: 'fail', status: canonical.status }));
  process.exit(1);
}
console.log(JSON.stringify({
  legacyBrowserPage: 'pass',
  legacyAssetBlocked: 'pass',
  legacyApiBlocked: 'pass',
  canonicalHomepage: 'pass',
}));
NODE

rollback_required=0
echo "[release-deploy] Production verification passed for source $(cat "$RELEASE_ROOT/current-source-sha.txt")."
