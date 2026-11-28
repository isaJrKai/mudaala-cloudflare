# Mudaala Media and Advertising Foundation

**Status:** Dormant foundation schema and architecture. Delivery and monetisation remain disabled.
**Release principle:** Build durable foundations now; activate only after security, verification, cost and operational gates pass.

## Product contract

Mudaala remains a commerce mall, not a general social network.

- Publishing is merchant-only. Ordinary shoppers do not publish media.
- Publishing is intended as a premium capability for verified shops. The current BusinessProfile.verified field is explicitly not backed by a verification process and MUST NOT be treated as proof. Until real verification and premium entitlement are implemented, publishing stays disabled.
- Shop media belongs to the merchant's shop. It does not automatically become an advertisement.
- Shop media may be shop-only or separately approved for shared discovery.
- Product catalogue listings remain the selling surface. Shop media is separate and must not pollute product search, inventory, saved searches or product counts.
- Paid advertising is a separate distribution product. The desktop Explore right rail is the initial display placement. Discovery-native and shop spotlight placements are reserved for later.
- The right rail must be labelled Sponsored, subordinate to the catalogue, frequency-capped, and absent on narrow viewports. Mobile sponsored placements need a separate design.
  
## Existing photo pipeline

The existing upload flow is deliberately image-only (JPEG, PNG, WebP) and uses a private quarantine bucket, short-lived signed upload URLs, server-side object inspection, moderation and controlled promotion. Do not expand its MIME allowlist or reuse image completion endpoints for video.

## Video provider boundary

Cloudflare Stream is the leading candidate, not yet configured or adopted. Keep provider-specific details behind an adapter.

- Browser requests a server-created, short-lived upload intent.
- Server binds it to authenticated owner, shop, purpose, expected media kind, byte ceiling, duration ceiling and expiry.
- Upload goes directly to the provider; the application Worker does not proxy video bytes.
- Provider webhook is signature-verified and reconciled against the stored intent and owner. Never trust client-supplied provider asset IDs or completion claims.
- Completed provider assets remain unpublished until metadata, duration, dimensions, encoding state, moderation and entitlement are verified.
- Initial video ceiling: 30 seconds. Byte ceiling and allowed dimensions/codec profile must be configured from observed economics and provider limits before enabling uploads.
- Generate provider thumbnails; never trust client-supplied thumbnails as canonical.
- Playback uses adaptive delivery and lazy loading; no autoplay with sound. Respect reduced-data/save-data preferences.
- Failed moderation, provider outage, invalid webhook signature, expired intent or owner mismatch fails closed.
- Media deletion removes provider assets and invalidates public references; deletion is idempotent and auditable.

## Media lifecycle

`CREATED → UPLOADING → QUARANTINED → PROCESSING → PENDING_REVIEW → APPROVED → PUBLISHED`

Recovery/terminal states include `REJECTED`, `EXPIRED`, `PROCESSING_FAILED`, and `DELETED`. State transitions are server-owned. Public delivery requires approved moderation and eligible publication state.

## Data model

- `MediaUploadIntent`: owner-bound, expiring upload capability record.
- `MerchantMedia`: merchant-owned media metadata, lifecycle, shop/listing scope, visibility and discovery eligibility.
- `AdCampaign`: advertiser, schedule, objective, currency and budget in integer minor units.
- `AdCreative`: approved media reference and named placement; creatives cannot bypass media moderation.
- `AdDailyStat`: daily aggregate counters, not one permanent database row per impression.

The migration enables RLS and grants application runtime access only. Direct Supabase anon/authenticated access is denied. Application APIs must still enforce owner checks and verify an optional listing belongs to the same owner; RLS is not a substitute for tenant checks.

## Reserved advertising placement

Initial placement identifier: `DESKTOP_RIGHT_RAIL`, matching the empty right-hand Explore column. Ads may only be served from active, approved campaigns and creatives within schedule and budget. The ad-serving layer must enforce frequency caps, safe destinations, disclosure, category policy, pacing and deterministic fallback.

No auction/bidding system is part of this foundation. Direct-sold or manually scheduled campaigns are enough for an initial release.

## Feature gates

Keep `MEDIA_PUBLISHING_ENABLED` and `ADVERTISING_ENABLED` false/unset until activation checklists pass. Do not expose controls merely because tables exist.

### Media activation gates

1. Real merchant verification and premium entitlement checks exist and are server-enforced.
2. Stream account/token configuration is present; credentials never reach the browser.
3. Signed upload intent, webhook signature verification, ownership reconciliation and expiry cleanup are implemented.
4. Provider-side duration and size constraints are enforced; the 30-second policy is tested.
5. Moderation supports video and fails closed; image moderation is not a video moderation substitute.
6. Public playback, deletion, cache invalidation, quota and abuse tests pass.
7. Data usage and storage metering are visible to operations.

### Advertising activation gates

1. Campaign/creative review and advertiser eligibility are server-enforced.
2. Right-rail inventory is responsive and clearly disclosed as sponsored.
3. Click destinations are validated; impression/click counting resists trivial replay and bot inflation.
4. Budget pacing and spend limits are enforced atomically; currency uses integer minor units.
5. Frequency caps, content/category exclusions, takedown and audit history work.
6. No auction system is required for initial direct-sold campaigns.

## Cost controls

Track per-owner stored video minutes, delivered minutes, upload attempts, failed moderation and discovery plays. Establish merchant quotas and global monthly spend alerts before public activation. Recalculate provider pricing and quotas against live analytics before release.

## Implemented behind the closed publishing gate

The feature branch now contains the first application workflows, not just the schema:

- `POST /api/media/photos` and `POST /api/media/photos/complete`: short-lived signed quarantine upload, stored-object/header validation, image moderation and a pending human-review record. Private test mode does not promote photos into public storage.
- `POST /api/media/uploads`: creates a Cloudflare Stream direct-creator upload for a 30-second shop video, private playback, allowed Mudaala origins, and a short-lived upload URL.
- `POST /api/webhooks/cloudflare-stream`: verifies the exact raw-body HMAC signature with a five-minute timestamp tolerance, reconciles the stored upload intent, and moves fully encoded video to pending human review. It never auto-approves content.
- `GET /api/my/media`, `DELETE /api/my/media/:id`, and the `/seller/media` workspace: owner-scoped media listing, upload entry points and deletion.
- `GET /api/admin/media` and `POST /api/admin/media/:id/review`: admin-only review queue and explicit approval/rejection.
- `POST /api/my/media/:id/publish`: owner publishing after review, with separate `SHOP_ONLY` and `DISCOVERY` choices.
- Public shop pages show published photos and videos; the shared Explore discovery shelf shows approved shared media.
- `GET /api/media/:id/playback`: five-minute signed Stream playback tokens; a shop-only video requires the matching shop owner id.
- Admin-only campaign creation/review APIs, a live-campaign endpoint for `DESKTOP_RIGHT_RAIL`, and a tracked HTTPS click redirect. The right-rail ad card is only rendered when a valid active campaign exists.

### Admin-only test mode

The feature branch includes a separate, fail-closed test gate. For a controlled test deployment:

- Keep `MEDIA_PUBLISHING_ENABLED=false` and `ADVERTISING_ENABLED=false`.
- Set `MEDIA_TESTING_ENABLED=true` only after a dedicated test administrator has been designated.
- Set `MEDIA_TEST_ADMIN_USER_IDS` to the stable database user ID of that account. This dedicated feature allowlist is independent of `ADMIN_USER_IDS`; it grants access only to the private media/advertising test surfaces and never grants general administrator privileges. Do not use an email, phone number, request parameter or client-provided identity.
- Leave the allowlist empty until the test account exists. If the test flag or allowlist is missing, access fails closed.
- The allowlisted test account can use the private media workspace, review queue, private preview (including approved assets still held in quarantine), and `/admin/advertising` campaign builder/review page. Test mode never permits media publication or public ad serving. Other signed-in accounts and anonymous shoppers receive no experimental media or ads and retain the existing experience.
- Keep the test allowlist in Worker runtime configuration, never in browser code. Do not add the test account to the allowlist until its identity and admin privileges have been independently verified.

This private mode is distinct from public feature activation. Do not turn on the global media or advertising flags for this test.
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_STREAM_API_TOKEN` with only Stream write/read/delete permissions required by the implemented endpoints.
- `CLOUDFLARE_STREAM_WEBHOOK_SECRET` returned by the Stream webhook subscription API.
- `CLOUDFLARE_STREAM_CUSTOMER_CODE` for the Stream playback hostname.
- Configure the Stream webhook notification URL to `https://mudaala.store/api/webhooks/cloudflare-stream`.

Do not activate the feature gate until those secrets are set, the webhook subscription is verified, and the entitlement grant/revocation and moderation operations have been tested in staging. The current business-profile verification flag is still a placeholder, so no existing merchant should be treated as verified merely because the field exists.

## Explicit non-goals for this phase

- No public video uploads or playback enabled.
- No ordinary shopper posting.
- No campaign creation, billing, auction or ad serving enabled.
- No migration of existing photos away from current storage.
- No change to current catalogue/listing semantics.
