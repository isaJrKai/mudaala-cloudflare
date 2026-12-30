#!/usr/bin/env bash
set -euo pipefail

ROOT="$PWD"
RELEASE_ROOT="$ROOT/.mudaala-worker-release"
PREVIOUS_WORKTREE="$RELEASE_ROOT/previous"
CURRENT_STATIC="$RELEASE_ROOT/current-next-static"

export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/mudaala"
export DIRECT_URL="$DATABASE_URL"
export CRON_SECRET="build-only-placeholder"
export SETTINGS_ENCRYPTION_KEY="build-only-placeholder-key-32chars"
export ADMIN_PHONES="+256700000000"

install_toolchain() {
  npm install --no-save --no-package-lock @prisma/adapter-pg@6.19.3 pg@8.16.3 pg-cloudflare wrangler@4.148.0
  npm install --no-save https://pkg.pr.new/@opennextjs/cloudflare@64b3f6b5608c3835d31360f0bd602bbcbe90ae8d
  grep -R -n -F 'resolvedPath === result.path' node_modules/@opennextjs/cloudflare
}

rm -rf "$RELEASE_ROOT"
mkdir -p "$CURRENT_STATIC"

echo "[release-build] Installing the reviewed production toolchain."
install_toolchain

echo "[release-build] Validating schema and generating Prisma client."
npx prisma validate
npx prisma generate

echo "[release-build] Building current OpenNext Worker."
npx @opennextjs/cloudflare build

test -d .next/static
cp -a .next/static/. "$CURRENT_STATIC/"

PREVIOUS_SOURCE_SHA="$(tr -d '[:space:]' < ops/production-source-sha.txt)"
CURRENT_SOURCE_SHA="$(git rev-parse HEAD)"
if [[ -z "$PREVIOUS_SOURCE_SHA" || "$PREVIOUS_SOURCE_SHA" == "$CURRENT_SOURCE_SHA" ]]; then
  echo "Previous production source is missing or equals the current source; refusing release." >&2
  exit 1
fi

echo "[release-build] Fetching last verified production source: $PREVIOUS_SOURCE_SHA"
if ! git cat-file -e "$PREVIOUS_SOURCE_SHA^{commit}" 2>/dev/null; then
  git fetch --no-tags --depth=1 origin "$PREVIOUS_SOURCE_SHA"
fi
git worktree add --detach "$PREVIOUS_WORKTREE" "$PREVIOUS_SOURCE_SHA"

echo "[release-build] Building previous production Worker with the current asset generation."
(
  cd "$PREVIOUS_WORKTREE"
  export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/mudaala"
  export DIRECT_URL="$DATABASE_URL"
  export CRON_SECRET="build-only-placeholder"
  export SETTINGS_ENCRYPTION_KEY="build-only-placeholder-key-32chars"
  export ADMIN_PHONES="+256700000000"
  npm ci
  install_toolchain
  npx prisma validate
  npx prisma generate
  npx @opennextjs/cloudflare build
  PREVIOUS_NEXT_STATIC_DIR="$CURRENT_STATIC" node scripts/prepare-worker-static-assets.mjs
)

echo "[release-build] Staging previous and current immutable assets in the current Worker."
PREVIOUS_NEXT_STATIC_DIR="$PREVIOUS_WORKTREE/.next/static" node scripts/prepare-worker-static-assets.mjs

test -d "$PREVIOUS_WORKTREE/.open-next/assets/_next/static"
test -d .open-next/assets/_next/static
printf '%s\n' "$CURRENT_SOURCE_SHA" > "$RELEASE_ROOT/current-source-sha.txt"
printf '%s\n' "$PREVIOUS_SOURCE_SHA" > "$RELEASE_ROOT/previous-source-sha.txt"

echo "[release-build] Both Worker generations and their union asset sets are ready."
