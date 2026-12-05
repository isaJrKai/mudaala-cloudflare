# Seller photo protection

Mudaala serves public catalogue renditions while keeping seller source images in a separate private bucket.

## Storage contract

- `mudaala-photos` remains public so shoppers can browse without an account.
- `mudaala-photo-quarantine` remains private and is used while uploads are validated and moderated.
- `mudaala-photo-originals` must remain private. It stores unwatermarked seller originals.
- New upload requests send a public rendition and a clean source separately. Both are checked for image type, size, metadata and moderation before publication.
- The public rendition keeps the existing URL/key format. The clean source is stored under an extensionless opaque key, so a PNG or WebP source remains retrievable even when the public rendition is JPEG.
- Sellers receive a short-lived, 60-second signed URL only after an ownership lookup across listing, variant, shop profile, showroom, collection and supplier-catalogue references.

The client watermark is a deterrent, not a security boundary. A modified client can bypass it, and screenshots or manual reproduction cannot be prevented. Privacy comes from the private bucket and server-side authorization, not from the watermark.

## Existing-photo migration

The migration script discovers referenced public images, backs each original into a deterministic private key, then overwrites the public object with a watermarked derivative. Database URLs and public object keys are preserved.

1. Provision `mudaala-photo-originals` as a **private** bucket. Do not reuse or change the public `mudaala-photos` bucket.
2. Run `bun run photos:protect` in a trusted environment with production database and storage credentials. It is a read-only dry run and writes `mudaala-photo-protection-manifest.json`.
3. Review the manifest, owner counts, unsupported references and storage capacity. Confirm that an independent backup exists.
4. Arrange a controlled cache invalidation window. Existing CDN responses may continue to serve the old object until cached entries expire or are purged.
5. Run `bun run photos:protect --apply` only after the previous checks are completed.
6. Verify public images and seller original access for listings, variants, shop profiles, showrooms, collections and supplier catalogue items. Confirm that unauthenticated requests cannot access the private bucket.

The migration is intentionally separate from normal deployment. It is not run by the Worker release workflow. The script is safe to re-run because it uses an existing private original as the source of truth, but a re-run does not replace the need for backup and cache verification.

## Operational checks

- Keep the originals bucket private; verify its policy and public-access setting after provisioning.
- Keep storage credentials server-side. Never expose the service key in browser bundles or public runtime config.
- Confirm short-lived signed URLs expire and are not logged by application analytics.
- Verify account and listing deletion removes private originals without breaking public derivatives for other active references.
- Public derivatives are served with a short cache lifetime during legacy migration to reduce stale unwatermarked cache exposure. Normal application cache policy may differ once migration and cache purge are confirmed.

## Limitations

- Public derivatives remain viewable by design.
- Watermarks and rate limits reduce casual copying and bulk harvesting; they cannot make public images impossible to copy.
- Existing public cache entries are not instantly revoked by overwriting the object.
