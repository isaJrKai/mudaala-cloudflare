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

## Explicit non-goals for this phase

- No public video uploads or playback enabled.
- No ordinary shopper posting.
- No campaign creation, billing, auction or ad serving enabled.
- No migration of existing photos away from current storage.
- No change to current catalogue/listing semantics.
