# Mudaala Secure Merchant Media Ingestion Specification

**Status:** Proposed implementation specification  
**Scope:** Product photos, shop images, thumbnails, moderation, public delivery, deletion and future document/video formats.

## 1. Objective

Treat every uploaded asset as untrusted input until Mudaala has independently validated, decoded, transformed, moderated and approved it. A client-provided filename, MIME type, thumbnail or successful upload response is not evidence that the asset is safe.

Preserve the simple merchant experience: select a photo, receive clear progress, recover gracefully from slow or interrupted networks, and publish only when Mudaala's safety pipeline has completed.

## 2. Threat model

- Forged file extensions and MIME headers.
- Polyglot, malformed, truncated or parser-exploit files.
- Decompression bombs, extreme dimensions, excessive animation frames and memory exhaustion.
- EXIF/GPS/XMP metadata leaking location or device information.
- Malicious or misleading thumbnails that differ from the original.
- Replayed signed upload URLs, cross-user object substitution and guessed object keys.
- Abandoned quarantine objects and storage-cost attacks.
- Moderation-provider outages, false negatives and inconsistent moderation of derivatives.
- Public cache/CDN serving an object before approval or retaining a removed object.
- Future document/video payloads carrying scripts, embedded files, trackers or harmful content.

## 3. Canonical state machine

Every new asset should move through explicit states:

`CREATED → UPLOADING → QUARANTINED → VALIDATING → PROCESSING → MODERATING → APPROVED → PUBLISHED`

Failure or cleanup states:

`REJECTED`, `EXPIRED`, `PROCESSING_FAILED`, `MODERATION_UNAVAILABLE`, `DELETED`.

State changes are server-owned. A browser cannot mark an upload approved or published.

### 3.1 Create upload intent
- Authenticate the merchant and verify business capability.
- Create an unpredictable upload ID bound to actor, merchant, purpose, allowed format, expected maximum bytes and expiry.
- Apply IP, user, merchant and storage-budget limits.
- Sign a single-object upload capability for one method, one bucket/key and short expiry.
- Never expose storage credentials.
- Persist intent before issuing the URL so an upload cannot exist without an auditable owner/purpose.

### 3.2 Quarantine
- Quarantine bucket is private and never served by the public CDN.
- Object keys are random, non-user-controlled and scoped to one upload intent.
- Signed URLs must not allow bucket listing, arbitrary reads, writes to public keys or unbounded lifetime.
- Pending objects are never treated as catalogue assets.
- Cleanup expires abandoned uploads and revokes or lets short-lived capabilities expire.

### 3.3 Server-side validation
Validate actual stored bytes, not only metadata supplied by the client:
- Byte count and content length.
- Allowed MIME type and file signature.
- Parser success using a maintained, patched decoder.
- Dimensions, total pixel count, animation frame count and resource ceilings.
- Container structure and truncation.
- Expected object owner, key, purpose and upload-intent state.
- File extension is only a hint; it is not proof.

### 3.4 Canonical processing
The server-controlled processor must:
- Decode and re-encode the image into a controlled output format/profile.
- Normalise orientation.
- Apply maximum width/height/pixel policy.
- Strip EXIF, GPS, XMP, IPTC and unnecessary textual metadata according to a documented provenance policy.
- Generate thumbnails/derivatives from the canonical image, not trust client-generated previews.
- Ensure derivatives cannot contain content absent from the approved canonical source.
- Produce a cryptographic source/output hash and processor version.

Do not run unbounded image decoding or CPU-heavy transforms in a latency-sensitive Worker request. Evaluate a managed image service, dedicated isolated processor or queue-backed processing boundary. Compare cost, region/data transfer, latency, supply-chain trust, failure semantics and vendor lock-in before choosing one.

### Cloudflare Images transformation pilot (leading candidate, not yet adopted)

Cloudflare currently supports metadata controls for re-encoded image transformations. Its `metadata=none` mode discards C2PA, EXIF, XMP and IPTC-IIM; `metadata=copyright` preserves Content Credentials and the EXIF copyright tag while dropping other supported metadata. Cloudflare documents that when a source is returned unchanged, embedded metadata remains intact. Therefore a safe Mudaala design must force a real transformation and must not expose a raw-origin URL as a public fallback.

A low-complexity pilot to evaluate is:
1. Keep the original quarantined and then approved source object in private storage.
2. Allow only a controlled Mudaala Worker to read the source using a narrowly scoped server credential.
3. Serve a fixed set of server-defined transformed variants, using a real format/size transformation and an explicit metadata policy.
4. Never expose the private origin URL or allow a visitor to vary parameters into an unrestricted full-resolution/original response.
5. Test JPEG, PNG and WebP inputs, unsupported formats, no-op transformations, oversized dimensions, C2PA handling and metadata absence from the returned bytes.
6. Confirm that cache purge, deletion and access control work for transformed variants.

For Mudaala, `metadata=copyright` is the initial privacy/provenance candidate because it retains existing Content Credentials while discarding other supported metadata; `metadata=none` is the stricter privacy option if retaining provenance is not a product requirement. This is a deliberate product decision, not a silent vendor default.

Cloudflare Images is not a substitute for upload-intent ownership, quarantine, size/format limits, moderation, abuse quotas or independent testing. The pilot must verify that the transformation service actually re-encodes every accepted source and that the original cannot be fetched directly. Compare transformation cost and storage economics against a dedicated processor and the existing Supabase storage arrangement before adoption.

The upload can remain asynchronous: the merchant sees a clear processing state and can continue using the rest of the app. Retry must be safe and idempotent.

### 3.5 Moderation
- Moderate the canonical processed image and every independently published derivative where required.
- Keep policy categories explicit; sexual-content moderation is not proof of product authenticity, copyright permission, brand legitimacy or accurate availability.
- Provider outage or malformed response must fail closed for public publication.
- Store provider/model version, request ID, decision, timestamp and policy version; never store provider credentials or signed URLs in logs.
- Provide a humane appeal process for incorrect rejections.

### 3.6 Publication and delivery
- Promotion is a server-side state transition after all checks pass.
- Use a new immutable public object key; avoid overwriting a prior public object on retries.
- Keep the original untrusted upload private. Publicly serve only canonical derivatives.
- Set safe content type, cache control and response headers.
- Do not render untrusted document formats inline from the commerce origin.
- Keep public image URLs stable at the listing layer while allowing the storage/CDN origin to change.
- On removal, purge CDN cache and delete the public derivative, with auditable completion status.

## 4. Accepted formats and expansion policy

For the first secure pipeline, keep the accepted set limited to JPEG, PNG and WebP. Do not enable PDF, Office documents, archives, audio or video under the image pipeline.

Before accepting other formats, design separate controls:
- Malware scanning and file-type-specific sanitisation.
- PDF active content and embedded file handling.
- Office macro and external relationship policy.
- Archive path traversal, nested archives and decompression limits.
- Video/audio container parsing, transcoding, duration/size ceilings and moderation.
- Non-inline serving, download policy, retention and abuse review.

Image moderation is not antivirus scanning.

## 5. Idempotency and data integrity

- One upload intent can publish at most one canonical asset for a given purpose.
- Duplicate completion requests return the existing result or a safe state; they do not duplicate objects.
- A timeout between object promotion and database commit must be recoverable using an outbox/state reconciliation process.
- Store the original upload ID, owner, purpose, hashes, processing version, moderation result and publication state.
- A failed thumbnail must not make the original unsafe; either use a canonical server-generated fallback or keep the entire asset unpublished according to policy.
- Reconciliation must find orphaned DB records and orphaned objects.

## 6. Privacy and retention

- Strip location/device metadata before public access.
- Never log image bytes, signed storage URLs or access credentials.
- Define retention for rejected assets, pending uploads, appeal evidence and approved images.
- Support user deletion and legal takedown without losing the minimum evidence required for abuse investigations.
- Limit internal access to quarantine and moderation evidence; log access to sensitive content.

## 7. Verification suite

Test:
- Spoofed MIME, mismatched extension and malformed signatures.
- Truncated files, invalid chunks, polyglots and malformed containers.
- Tiny file with enormous dimensions, decompression bombs and animation abuse.
- JPEG EXIF/GPS, PNG text/XMP and WebP EXIF/XMP metadata.
- Client thumbnail that differs from source.
- Cross-user upload ID/key substitution.
- Expired and replayed signed URLs.
- Duplicate/concurrent completion.
- Moderation timeout, invalid provider response and provider outage.
- Processor crash, queue retry, storage outage and partial promotion.
- Abandoned quarantine cleanup and deletion/CDN purge.

## 8. Release gates

- Untrusted/quarantined objects are never public.
- Public outputs are server-canonicalised, size/dimension bounded and metadata-clean.
- Every public derivative has a successful moderation decision and provenance.
- Signed capabilities are short-lived, object-scoped and replay-safe.
- Cross-user substitution fails.
- Completion/promotion is idempotent.
- Cleanup, deletion, quotas and moderation outage paths are tested.
- No new file types are accepted without their own security design.

## 9. References

- OWASP File Upload Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- OWASP ImageMagick Security Policy guidance: https://imagemagick.org/security-policy/
- Cloudflare Images metadata controls: https://developers.cloudflare.com/images/optimization/features/
- Cloudflare Images origin access controls: https://developers.cloudflare.com/images/optimization/transformations/control-origin-access/
- Cloudflare Images metadata changelog (2026-11-23): https://developers.cloudflare.com/changelog/post/2026-11-23-expanded-metadata-preservation/
- Cloudflare Images pricing: https://developers.cloudflare.com/images/pricing/
- Cloudflare Queues: https://developers.cloudflare.com/queues/
