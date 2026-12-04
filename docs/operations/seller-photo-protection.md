# Seller photo protection

Mudaala serves public catalogue images while keeping clean seller sources private.

## Current storage contract

- `mudaala-photos`: public bucket for watermarked catalogue and shop image renditions.
- `mudaala-photo-quarantine`: private temporary bucket used for moderation.
- `mudaala-photo-originals`: private bucket for clean seller sources. Never change this bucket to public.
- New uploads preserve the original format in private storage and publish a Mudaala-watermarked JPEG rendition at the existing public URL pattern.
- Sellers can request a short-lived original URL through `GET /api/my/photos/:id.:ext/original`. The server checks the current seller's ownership references before signing the private object.

The client-side watermark deters casual reuse; it is not a security boundary. A modified client can bypass it, and screenshots or manual reproduction cannot be prevented.

## Existing-photo migration

Existing public objects remain unchanged until the migration is explicitly applied. The migration script discovers referenced images from listings, listing variants, shop profile and cover photos, showroom items and pages, product collections, and supplier catalogues.

1. Configure the existing production `STORAGE_*` credentials and production database connection in a trusted environment.
2. Run `bun run photos:protect` (dry run). Review the generated `mudaala-photo-protection-manifest.json` and console count.
3. Confirm the private originals bucket exists and is still private.
4. Run `bun run photos:protect --apply` only after reviewing the dry-run manifest and arranging an operational backup window.
5. Verify representative public URLs, private originals, shop pages, product pages, collections, showrooms, variants, and supplier catalogue surfaces.

The migration preserves public object keys and database URLs. It first copies each referenced public object into private storage, then overwrites the public object with a watermarked derivative. Existing public CDN cache entries may remain visible until their cache TTL expires; do not describe the migration as instantaneous revocation.

The migration is not part of the deploy workflow and must not be run automatically during a normal release. Do not delete the private originals after migration. Do not change the public bucket to private: buyers must continue to browse without signing in.

## Limitations

- Watermarks and rate limits reduce casual copying and bulk harvesting; they do not make public content impossible to copy.
- Public derivatives remain viewable by design.
- Private originals are protected by bucket privacy and server-side signed URLs, not by hiding a URL in the browser.
- Existing URLs and QR destinations must be smoke-tested after any image migration.
