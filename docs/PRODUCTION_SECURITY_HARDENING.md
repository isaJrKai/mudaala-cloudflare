# Mudaala production security hardening

**Status:** Active implementation branch; release is gated on CI, complete route coverage review, production-safe database verification, and deployment checks.
**Branch:** security/production-hardening-2026-12
**Baseline:** `034b5fa1f5f3e292a5f91c153706394fd48b4bf5` (main after image-ingestion metadata release, 2026-12-05).

## Workstreams and verified baseline

### 1. Session-token storage

- [x] New sessions store only a versioned SHA-256 digest in the existing Session.id primary-key column; the raw bearer credential is never persisted.
- [x] Legacy raw 64-hex session IDs are atomically replaced with their digest on successful authentication.
- [x] Google identity recent-auth checks use the shared digest-aware session lookup; logout revokes the hashed ID and only the exact legacy token format.
- [x] No Prisma schema change or production DDL is required for session hashing.
- [x] Rollback behaviour is explicit: reverting to a pre-hash Worker invalidates hashed sessions; affected users sign in again. No raw credential copy is retained for rollback.
- [x] Add unit coverage for deterministic SHA-256 output and distinct inputs.
- [ ] Run full auth regression tests: password login, Google login, cookie transport, explicitly enabled preview Bearer transport, expiry, suspension, logout, account deletion and concurrent legacy-session upgrade.
- [ ] Confirm no logs, response payloads, analytics, or audit records capture raw session credentials.

No schema migration is required. Existing raw-ID sessions migrate lazily on successful authentication; the optional resumable backfill is only run after the hash-aware Worker is deployed. A rollback to the pre-hash Worker requires affected users to sign in again.

### 2. Account deletion and retention

- [x] Add a proposed retention policy and initial personal-data/storage map in ACCOUNT_DELETION_AND_RETENTION_POLICY.md.
- [ ] Inventory every user-owned and user-referenced relation, including affiliate Restrict edges and all sales/stock descendants.
- [ ] Replace destructive account deletion with a reviewed anonymization/tombstone workflow that preserves required transaction and stock history.
- [ ] Add isolated-database integration tests and verify restore before any production migration.

The existing account-deletion route now locks the User row and performs the retention preflight plus deletion in one database transaction. It blocks deletion when sales, stock movements, business-product stock records, supplier catalogue items, affiliate offers/partnerships/conversions, wholesale programmes/applications/partnerships, merchant enquiries, ad campaigns, appeal cases, or policy violations exist, preventing those records from being cascade-deleted and closing the race with concurrent FK-backed writes. Other dependent data can still cascade for accounts without those records; a full anonymization/tombstone workflow is still required.

### 3. Rate limiting and browser protections

- [x] Add a shared Durable Object-backed per-IP limit to GET /api/shops/check-name (20 requests/minute).
- [x] Confirm GET /api/shops/search already uses the shared limiter (60 requests/minute); do not duplicate it.
- [x] Add a shared proxy-level baseline to every API route (excluding OPTIONS preflight): 1,800 requests/minute per trusted client IP globally and 300 requests/minute per client IP + method + path. This covers handlers without a local rate-limit call.
- [x] Route inventory: the current repository tree contains 154 `src/app/api/**/route.ts` handlers. The shared proxy matcher applies the global and per-route Durable Object budgets to all `/api/*` methods except OPTIONS, so baseline coverage no longer depends on each handler importing `hit()`.
- [x] Baseline coverage is 1,800 requests/minute per client IP across API traffic plus 300 requests/minute per client IP + method + path. A default-branch code search found 57 route handlers with explicit `hit()` overrides; this PR adds a stricter 20/minute budget to shop-name checks.
- [ ] Enumerate every App Router endpoint and classify public reads, expensive reads, authentication, writes, uploads, webhooks and scheduled jobs. Retain or add stricter endpoint-specific budgets where the generic ceiling is too permissive.
- [ ] Add end-to-end tests proving proxy-level 429 behaviour and 503 fail-closed behaviour when the production Durable Object binding is unavailable.
- [x] Replace static script-src unsafe-inline with a request-scoped nonce CSP and strict-dynamic in proxy.ts; style-src retains unsafe-inline because CSS-in-JS/inline styles still require it. The production script policy no longer permits inline scripts without a nonce.
- [ ] Verify nonce propagation and all production pages, preview iframe, server actions and Telegram integration in browser E2E before release.
- [x] Change session cookies to default to SameSite=Lax; retain SameSite=None only for exact hosts explicitly listed in SESSION_COOKIE_CROSS_SITE_HOSTS.
- [ ] Configure the exact preview hostname allowlist and verify the real production storefront never matches it.

Production already has a shared Durable Object rate-limit authority. The Redis adapter is legacy/test and must not be promoted to production security authority. The shop-search route already has a limit; the check-name route was missing one.

- [x] Read-only Cloudflare Worker configuration inspection confirms `MUDAALA_RATE_LIMITER` is bound and `SETTINGS_ENCRYPTION_KEY` is present as a secret; the rate limiter uses this as its configured pepper fallback. Secret values were not read or exposed.
- [x] Set `FRAME_ANCESTORS="'none'"` in the Wrangler production vars so the next deployment denies all framing; the currently deployed Worker has not yet received this config change.
- [x] Preserve Next.js development loading from the Cloudflare sandbox origin family with `allowedDevOrigins: ["*.space-z.ai"]`. This is a development-origin setting only; it does not broaden production frame ancestors, CSRF trust or cookie exceptions.
- [ ] Verify the deployed `frame-ancestors 'none'` and `X-Frame-Options: DENY` response headers after rollout. Keep `SESSION_COOKIE_CROSS_SITE_HOSTS` unset in production; configure only the exact preview hostname in the separate preview environment if iframe cookies are still needed. The live production Worker inspection found no cookie-host allowlist, so production cookies currently default to SameSite=Lax.

### 4. Data types and product surface

- [x] Profile every Float-backed monetary field, its writers/readers, JSON/API contract and production values. Current schema inventory: ShowroomItem.price; Listing.price and Listing.compareAtPrice; PriceSnapshot.medianPrice; ListingVariant.price. Float quantity, Listing.quantity, ListingVariant.stockQuantity and BusinessProfile.lat/lng are not monetary fields and are excluded.
- [x] Profile the five Float-backed monetary fields and all populated values in production; every current amount is a whole UGX value.
- [ ] Convert the five money fields to whole-UGX Prisma Int values in a separate release. The live production columns remain PostgreSQL double precision; do not ship a Prisma Int schema until the matching guarded database migration is reviewed, a production restore point is verified and the migration has a rollback/reconciliation plan.
- [x] Whole-UGX input validation and final-median rounding are implemented without changing the production column types.

#### Monetary field impact profile (read-only production profile, 2026-12-04)

A read-only aggregate query against the active Supabase production database found 38 Listing rows (36 non-null prices, 10 non-null compare-at prices), 5 ShowroomItem rows (3 non-null prices), 0 ListingVariant rows, and 0 PriceSnapshot rows. Every existing non-null value across the five Float-backed money fields was a whole number. Observed ranges: Listing.price 300–1,600,000 UGX; Listing.compareAtPrice 500–300,000 UGX; ShowroomItem.price 42,000–1,900,000 UGX. All 38 Listing rows use UGX. The session table contained 43 legacy 64-hex IDs in the read-only profile. New Worker sessions use hashed primary keys, and legacy rows migrate lazily on successful authentication; an optional resumable backfill is available after deployment. No individual user or session values were selected. No secondary token column or Prisma migration is required. A rollback to a pre-hash Worker requires users with migrated sessions to sign in again.

| Field | Writers / derivation | Readers / contract | Migration note |
|---|---|---|---|
| Listing.price, Listing.compareAtPrice | listing publisher; listing PATCH; seed tooling | listing APIs, cards, detail pages, public showroom payloads; client types currently expect JSON numbers | Current currency registry contains only UGX, marked zero-decimal. Production profile found no fractional values; Listing and compare-at validation now enforce whole UGX. |
| ListingVariant.price | owner-scoped variant replacement API | variant API responses, basket and listing detail price selection | Preserve JSON number output and verify cart totals / selected-variant calculations. |
| ShowroomItem.price | seller showroom POST API | seller showroom and public showroom responses | Also UGX; preserve null = price undisclosed. |
| PriceSnapshot.medianPrice | cron-derived median of seller medians | Home price-trend API, mover calculations and charts | Even-sized samples can produce half-shilling medians; the final aggregate now uses deterministic Math.round rounding before persistence. |

- Quantity fields (Listing.quantity, ListingVariant.stockQuantity, StockMovement.quantityDelta) are inventory measurements, not money; keep their current precision independently.
- BusinessProfile.lat/lng are coordinates; do not include them in a money migration.
- Prisma Float currently serializes as JSON numbers. Prisma Int also serializes as JSON numbers, so an Int migration can preserve the client contract; Decimal would require explicit response serializers because Prisma Decimal commonly serializes as strings.
- Before applying the separate money-type migration, read-only production profiling must report per-field row counts, null counts, non-integer values, min/max, values outside allowed bounds, and a before/after total reconciliation. Do not silently round listing prices or discount prices. Confirm the snapshot rounding rule separately.
- [ ] Freeze new affiliate and wholesale scope until merchant catalogue density justifies it; preserve existing records, migrations and code. Do not drop tables or cascade-delete commercial history. Advertising is already disabled unless ADVERTISING_ENABLED=true; verify the production value and leave it off during this phase. Affiliate and wholesale do not currently expose a single shared module-level environment kill switch in the inspected code, so do not assume they are globally parked.

- [x] Read-only production surface profile: 43 users, 26 business profiles, 38 listings and 5 showroom items; all 43 users, 26 profiles and 38 listings are marked non-seed; 2 affiliate offers but 0 affiliate partnerships/conversions; 0 wholesale programmes/applications/partnerships; 0 ad campaigns, ad creatives or merchant-media rows. The production Worker has ADVERTISING_ENABLED=false.
- [ ] Affiliate and wholesale are scope-frozen, not globally disabled: preserve the two existing offers, and do not claim a runtime kill switch exists. A separate, reviewed UX/API gating change is required before describing either module as parked in production.
- [x] Add the initial personal-data/storage map in the account-deletion policy.
- [ ] Verify the live model/table inventory and migration state before any schema reduction.

## Release gates

1. CI: formatting/lint, TypeScript, Prisma schema validation/generation, unit and API integration tests.
2. Auth: all legacy and new session transport paths pass; raw session tokens never appear in the database after successful upgrade.
3. Rate limits: route matrix reconciled against the actual route tree; Durable Object unavailable tests fail closed.
4. CSP/cookies: production and preview browser E2E passes, including sign-in, navigation, Telegram embed and all inline-dependent framework paths.
5. Data retention: isolated restore drill and account-deletion test matrix pass; sales/stock/affiliate records reconcile before and after anonymization.
6. Money migration: keep PostgreSQL and Prisma column types aligned until the separate whole-UGX DDL release has fixture-conversion coverage, an approved production backup/restore point, reconciliation and a rollback plan.
7. Deployment: guarded production deploy, live health/auth/catalogue checks, Worker error/CPU telemetry review and post-deploy smoke tests.

Session hashing uses the existing primary key and requires no production schema migration. The Worker can be deployed after the exact-head CI and live smoke tests pass. Do not use `prisma db push`, `migrate reset`, or destructive SQL against production. The optional session backfill must run only after the hash-aware Worker is live.
