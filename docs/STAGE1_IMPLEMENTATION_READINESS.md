# Mudaala Stage 1 implementation-readiness record

Prepared: 13 December 2026

Status: PR #556 is ready for review. The user explicitly authorized taking this Stage 1 slice to the live Mudaala app. F01/F02/F03/F05 acceptance passed on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`; the F05 production schema migration has been applied and verified. The application code is not yet merged or deployed.

## Baseline and provenance

- Historical audit source: `0addaf23bf0bd057fbbc97f14e4f4fcbeb424d7e`.
- Revalidated application source: `f0fece73aa357e184e833c45afdfd0aacd4aaa56`.
- Preparation branch: `prep/stage1-release-safety`.
- Preparation PR: #556.
- Current Worker observed during the baseline: `mudaala-cloudflare`, version 650, deployment `2b6e9cc9-9a5d-4c72-a3ee-887c4a66a04a`.
- Source-to-Worker identity remains correlated by release-run timing, not directly attested in Worker metadata (F16 remains partial).

## Release-safety blockers addressed by PR #556

The previous production release path was not safe for a programme that prohibits production fixtures or destructive customer-data tests:
- The production deploy ran automatically on pushes to `main`.
- A post-deploy smoke step registered a disposable live account, uploaded an image, fetched its public object, and deleted the account.
- Other live verification workflows called public search, listing, shop and collection endpoints; listing detail GET can increment analytics and run expiry work.
- Other probes posted to rate-limit and Telegram webhook endpoints.

PR #556 removes production account/upload/delete fixtures and stateful probes from the release path, leaving bounded GET release checks. Full customer-facing search, account, photo and mobile checks are moved to manual staging-only workflows. Each requires a GitHub `staging` environment and `STAGING_APP_URL`; production hostnames are rejected before testing. The staging API/photo suite additionally requires `STAGING_ADMIN_SHOP_ID`. The production workflow accepts manual dispatch or a `main` push whose commit message contains `[deploy-production]`; ordinary main merges do not deploy. The PR merge for this release will carry that marker.

These release-safety changes are in PR #556. Cloudflare PR previews have been disabled because the Worker has no isolated preview bindings; its previous preview build compiled but failed at the preview deploy command. Cloudflare's connected main-branch build remains a dry-run and is not the live release path.

## Staging topology and separation requirements

A persistent external staging environment is one possible later release-validation target, but it is not required to begin the first implementation slice. The existing `mudaala-concept-preview` Worker is not staging: it uses preview-only configuration and a dummy local database URL, and targets an old experimental branch.

### Selected no-cost verification route

Use the existing GitHub Actions validation job:
- GitHub-hosted runner provides disposable PostgreSQL 17.
- The workflow creates the Prisma schema in that database with `npm run db:push`.
- API integration tests run against the local Next.js server, with synthetic users/listings created by the test harness.
- Browser journeys run against the local app, not `mudaala.store`.
- The job is isolated per workflow run and its database disappears with the runner.
- No production data, production credentials, external database branch, paid Hyperdrive, or persistent Worker is required.

This is sufficient for repeatable F01/F02/F03/F05 regressions at the component/API/database level. It is not a complete deployed-Cloudflare staging environment: Worker-specific resource behaviour, cross-region storage/CDN behaviour and real-provider callbacks still need isolated release qualification later.

The manual staging workflows in PR #556 remain deliberately blocked until a genuinely isolated HTTPS staging host exists. They require `STAGING_APP_URL` (and `STAGING_ADMIN_SHOP_ID` for the admin photo suite) and reject production hostnames; they must never fall back to `mudaala.store`.

### Deferred persistent staging topology

Only when there is a funded need for deployed Worker verification, provision independent resources:
1. A fresh Supabase development branch with no production data.
2. A staging Cloudflare Worker (separate script name and workers.dev hostname), deployed from the candidate source SHA.
3. A new Hyperdrive configuration whose origin is the Supabase branch, using the non-privileged `mudaala_runtime` role.
4. An independent Durable Object namespace for the rate limiter. Never bind staging to the production namespace.
5. Independent Storage buckets/credentials for published originals and private quarantine. Do not reuse production bucket credentials or object paths.
6. No production hostname, custom domain, production OAuth callback, production Telegram bot, production VAPID identity or production cron jobs.
7. Unique staging values for `DATABASE_URL`, `CRON_SECRET`, `SETTINGS_ENCRYPTION_KEY`, `STORAGE_*`, and any provider keys. Secrets are entered in provider dashboards, not committed or pasted into chat.
8. Disable all scheduled triggers in staging. Cron/Telegram/notification integrations must not message real sellers or shoppers.
9. GitHub Environment `staging` with `STAGING_APP_URL` and `STAGING_ADMIN_SHOP_ID`; use protected deployment approvals for staging secrets if available.

### Cost decision

Persistent Supabase staging was declined and will not be created as part of this work. The quoted development-branch compute estimate was $0.01344/hour (approximately $9.81 for 30 days of continuous runtime). No branch was created and no charge was incurred. Implementation and first-line regression verification use the disposable GitHub Actions PostgreSQL service instead.

## Database compatibility observations

Read-only production schema comparison found 70 Prisma models and 70 corresponding public tables. 787 Prisma scalar column names matched physical columns; the single apparent field-name difference is expected because `WholesalePartnership.allowedProductIds` maps to physical `allowedListingIds`. No table was missing in this comparison.

The live project does not have Prisma's `_prisma_migrations` table. Supabase migration tracking is separate. Do not run `prisma migrate deploy` blindly against a fresh branch. After branch creation, validate its table/column shape and migration status against the candidate Prisma schema before deploying the Worker. Use only the repository's reviewed migration path and disposable database tests.

All 70 public tables currently have RLS enabled, none has FORCE RLS. The `mudaala_runtime` role is not superuser and does not bypass RLS; its `mudaala_runtime_access` policies are broad `USING (true)` policies by design, with API-level tenant checks still mandatory. Direct `anon` and `authenticated` table grants were not present in the inspected metadata. This is structural evidence, not tenant-isolation proof (F14).

## Approved F12 commercial starting policy

- Public UGX selling prices, variant prices and recorded sale unit prices: whole shillings.
- Internal operational costs: preserve up to two decimal places when required.
- Countable units: whole quantities.
- Measured units: up to three decimal places only where the actual unit permits them.
- Discount percentages: floor to whole percentages; suppress a 0% badge.
- Compute exact line extensions, round each line to whole UGX, then sum the rounded line amounts.
- Unknown prices stay unknown; currencies must never be mixed.

### Unit granularity — implemented defaults and unresolved increments

The current catalogue in `src/lib/constants.ts` contains 48 units. The code now applies only the confirmed, conservative increments:

| Unit class | Units | Implemented increment |
|---|---|---:|
| Weight | kg, tonne | 0.001 of the named unit |
| Volume | litre | 0.001 L |
| Length | metre | 0.001 m |
| Base measured units | gram, ml | 1 g / 1 ml |
| Countable / packaged | piece, pair, set, pack, box, carton, dozen, bag, sack, crate, tray, bale, bunch, bundle, jerrycan, bottle, tin, can, jar, tube, sachet, cup, glass, slice, plate, egg, head, sheet, bar, plank, roll, ream, pallet, batch, trip, load | 1 |
| Increments not yet confirmed | gallon, yard, foot, inch, square-metre, cubic-metre, custom/unknown units | 1 |

This means 0.5 kg is allowed, but 0.5 pieces, 0.5 gallons and 0.5 square metres are rejected until their practical minimum increments are explicitly confirmed. The three-decimal storage scale is not blanket permission to fractionalise every unit. Pack multiples (for example 6 pieces) remain separate commercial rules from base quantity precision.

The policy is enforced at listing creation/edit, variant stock, basket restoration/steppers, enquiry basket submission, business stock, sale recording, affiliate conversions and wholesale programme quantities. UI steps follow the same unit policy; the API remains authoritative.

The unresolved increments are deliberately not inferred from the DB's Decimal(14,3) columns. Any future change should include seller-facing unit labels, UI steps, API validation and tests together. The currently implemented table is intentionally conservative, not a claim that every real-world trade unit has been fully classified.

Context-specific maximums remain separate (for example current business quantities up to 10,000,000 and buyer basket/enquiry quantities up to 99). A single global max must not replace route-specific safety limits.

### Rounding tie rule — approved and implemented

For non-negative monetary values, use exact decimal arithmetic and **round half up** when a final whole-UGX line amount is required. This is the chosen tie rule for line extensions. Do not use binary floating-point to determine whether a value has permitted decimal places. Example: 12.345 UGX rounds to 12 UGX under half-up only if the agreed source value is truly in three decimals; in public sale pricing the unit price remains whole UGX, and fractional products arise through quantity, not a fractional unit price.

Internal operational costs remain a separate two-decimal domain. Public prices, quantities, costs and report totals use separate helpers. Gross profit is calculated from whole-UGX line revenue less exact two-decimal unit cost multiplied by exact quantity, then rounded half up to two decimal places.

### Field-to-domain mapping for implementation

| Data field / surface | Domain | Precision/rule |
|---|---|---|
| `Listing.price`, `compareAtPrice`, `ListingVariant.price` | Customer-facing selling price | Whole UGX |
| `BusinessProduct.sellingPrice`, `SaleItem.unitPrice` | Merchant selling price / recorded sale unit price | Whole UGX |
| `WholesaleProgrammeProduct.wholesalePrice` | Supplier-to-retailer selling price (UGX launch flow) | Whole UGX, subject to validating product-unit contract |
| Basket line price snapshot | Snapshot of customer-facing listing price | Whole UGX; unknown remains null |
| `SaleItem.lineTotal` | Recorded sale line extension | Round each line to whole UGX, then sum |
| `BusinessProduct.costPrice`, `SaleItem.unitCost` | Internal operational cost | Up to 2 decimals |
| `AffiliateOffer.commissionValue`, `AffiliateConversion.commissionValueSnapshot` | Contractual commission parameter | 2 decimals (percentage or fixed reward); do not classify as retail selling price |
| `AffiliateConversion.commissionAmount` | Calculated commission payable | 2 decimals, exact half-up after approved commission calculation |
| `AffiliateConversion.productSubtotal` | Referred merchandise value | Must be derived from approved whole-UGX sale lines; do not accept a conflicting independently rounded total |
| Wholesale opening/reorder order minimums | Commercial order threshold (UGX) | Whole UGX unless a separately approved accounting term requires cents |

The existing `BusinessProduct` and `SaleItem` Decimal(14,2) columns can store whole prices without a type change, but the API validators and calculation paths must enforce the whole-UGX domain. A separate migration decision is required before changing database types or adding CHECK constraints. Listing and variant prices are Float in the Prisma model; do not use binary floating arithmetic to decide their precision.

### Quantity boundary map

Apply the unit policy where the product's unit is known:
- Listing creation/edit: validate `quantity` against `unit`; if unit is countable, whole quantities only; measured units use their approved increments.
- Variant creation/edit: `stockQuantity` uses the parent listing's unit; variant price is whole UGX.
- Buyer basket restore and quantity steppers: validate each line using the snapshotted unit. A legacy basket line with an unknown unit defaults to discrete whole quantity; invalid lines are discarded safely.
- Initial enquiry basket: fetch/resolve the product unit, then validate each requested quantity against that unit, not only a generic 3-decimal cap.
- Business opening stock, reorder level and stock movements: validate against the BusinessProduct unit. Zero is valid for stock balance/reorder threshold; movement quantity must be positive.
- Sale recording and returns: validate against the stored BusinessProduct/SaleItem unit; return quantity must also be no greater than the remaining sold quantity.
- MVP conversion quantity: resolve the referred listing's unit and apply the same increment.
- Wholesale minimum quantity and pack increment: both conform to the product unit when a programme is saved. The exact minimum/multiple enforcement must also be applied at any future order-quantity boundary; a pack increment is a commercial multiple (for example 6 pieces), not the base precision step.

The unit policy should live in one dependency-free module imported by validators and calculations. UI controls may guide users, but API and database transaction boundaries remain authoritative.

## First implementation slice: implementation status

The F01, F02, F03 and F05 code changes are implemented in PR #556. Their disposable PostgreSQL acceptance suite passed on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`; the final workflow-gate edit is being validated separately. The application code is not yet merged or deployed. No independent human review is recorded. Deployed staging qualification remains deferred because no isolated staging Worker/database is provisioned.

### F01 — preserve showroom sections and photos

Implementation is present on this branch:
- The editor models the complete ordered section array, retains every existing section photo URL, and supports explicit add/remove/reorder/edit actions.
- Title, theme, gallery and product-only changes omit `sections`; only an intentional section edit sends the full ordered collection.
- PATCH requires `expectedUpdatedAt` and uses owner-scoped compare-and-swap. A stale editor receives HTTP 409 and keeps its local draft for review.
- The disposable acceptance harness checks a title-only edit across three sections/photos, a stale-save conflict, and a section-body edit with order/photo preservation.

**Verification status:** passed in the disposable PostgreSQL/browser acceptance run on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`. The run preserved all three sections and photos through a title-only save, rejected a stale save with HTTP 409, and preserved neighboring section order/photos during an intentional section edit.

### F02 — unify public discount presentation

Implementation is present on this branch:
- The server-rendered public listing page uses `getListingPriceSummary`, the same shared policy used by the commerce listing/detail UI.
- Discount percentages floor to whole percentages; a calculated 0% discount is not shown.
- The disposable acceptance harness renders a synthetic listing priced at UGX 14,900 against UGX 20,000 and asserts the public HTML contains 25%, never 26%.

**Verification status:** passed in the disposable PostgreSQL/public-page acceptance run on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`; the public page rendered a 25% discount for UGX 14,900 against UGX 20,000 and did not render 26%.

### F03 — exact decimal parsing and arithmetic

Implementation is present on this branch:
- `src/lib/exact-decimal.ts` parses decimal values into scaled integers without binary-float equality checks. It provides canonical formatting, half-up division and whole-UGX line extension.
- Public UGX selling prices, sale unit prices, product subtotals and wholesale prices are whole shillings. Internal costs and partner commission values retain their separate two-decimal domain.
- The current conservative quantity defaults permit three decimal places for kg, tonne, litre and metre; gram and ml are whole base units; counted, packaged, unknown and not-yet-approved units remain whole. A three-place numeric scale is not treated as blanket permission for fractional pieces.
- The policy is wired through listing create/edit, variant stock, seller business-product create/update, stock movements, recorded sales/returns, basket restoration and totals, initial basket enquiries, wholesale minimums/pack increments and affiliate conversions. Listing/variant, seller, basket, MVP and wholesale controls display the selected unit's increment. Listing unit changes and variant replacements lock the parent listing row and revalidate variant stock under the current unit in one transaction.
- Sale line totals round once to whole UGX using exact quantity × whole unit price; revenue sums stored whole-UGX lines. Internal unit cost remains two decimals and gross profit is calculated separately.
- The disposable acceptance harness checks 0.29 internal cost, 1.001 kg, rejection of fractional pieces, a measured-quantity sale, stock deduction, whole-UGX line rounding, revenue and gross profit. Unit-policy tests cover excess precision and unknown-unit defaults.

**Policy caveat:** the code deliberately leaves unconfirmed unit increments conservative. The exact unit matrix still requires final review; no broader fractional-unit permission should be inferred.

**Verification status:** passed in the disposable PostgreSQL acceptance run on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`, including 0.29 internal cost, 1.001 kg measured quantities, fractional-piece rejection, and exact sale-line arithmetic. Unconfirmed unit increments remain intentionally conservative and require separate review.

### F05 — retry-safe initial enquiries

Candidate implementation is now present on `prep/stage1-release-safety`:

- The initial enquiry client creates one UUID for a logical submission and reuses it with the exact canonical payload after a failed or lost response. The dialog cannot be dismissed while the POST is in flight; after an uncertain failure, dismissal/reopening preserves both the pending UUID and exact message draft. Successful send clears the pending key; editing the intent creates a new key.
- Initial POST accepts an optional UUID, computes a SHA-256 fingerprint over client-authored intent, and checks the sender-global key before rate limiting, listing availability or thread creation.
- Follow-up POST uses the same sender-global key space, checks a committed retry before requiring an OPEN thread, and rejects a key reused for different content or a different submission kind.
- Both paths atomically create the message, update the thread/inbox and create the in-app notification. A uniqueness/serialization loser re-reads the winning message; only the winning transaction initiates push delivery.
- `requestFingerprint` is nullable for legacy messages. The migration preflights duplicate non-null sender/key pairs, adds the fingerprint column and replaces the enquiry-scoped unique index with sender-global uniqueness. Existing message rows and notification history are not rewritten.
- `src/lib/enquiry-idempotency.test.mjs` tests canonical fingerprint behavior. The disposable-database acceptance harness exercises concurrent initial and follow-up requests, retries on both new and existing threads, same-key/different-payload conflicts, intentional new submissions, replay after fulfilment/resolution and rate-limit exhaustion, cross-route key reuse, and single-message/single-notification outcomes.

**Verification status:** passed in the disposable PostgreSQL acceptance run on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`, including concurrent initial/follow-up retries, changed-payload conflicts, replay after fulfilment/resolution and rate-limit exhaustion, and single-notification outcomes. After a fresh production preflight confirmed 8 existing messages, 1 keyed message and 0 duplicate sender/key groups, migration `20261213135153_sender_global_enquiry_idempotency` was applied. Post-migration verification confirmed the nullable fingerprint column, sender-global unique index, removal of the old thread-scoped index and preservation of all 8 messages. The legacy keyed message has a NULL fingerprint by design.

## F04 and F06 boundary

Do not expand variant basket support or add per-message immutable variant snapshots in this first slice. Those alter commercial contracts and require separate design approval. Preserve current exact-option enquiry behavior.

## Verification gates

- F01/F02/F03/F05 first run against disposable PostgreSQL and the local CI application. Persistent/deployed staging is a separate, deferred qualification step.
- Independent review for all four critical fixes.
- F14 cross-tenant checks use two staging merchants, a shopper and admin; no production identities.
- F15 manual/automated accessibility tests.
- F11/F13 performance tests use fixed staging/device/network profiles; detail GETs may affect analytics or expiry in production, so never use production to measure them.
- Every result records candidate SHA, environment, fixture ID (synthetic only), expected/observed result, UTC timestamp, executor, reviewer and evidence link.
- Mark tests NOT RUN/BLOCKED/INCONCLUSIVE where appropriate. Source review is not reproduction; CI pass is not staging proof; staging pass is not production proof.

## Current readiness state

- [x] Current-source review for F01/F02/F03/F05
- [x] F12 money policy approved
- [x] Read-only database/schema baseline
- [x] Release-safety changes prepared in PR #556
- [x] Staging-only verification workflows with production-host rejection
- [x] No-cost verification route selected: GitHub Actions disposable PostgreSQL 17
- [x] Local API/browser acceptance harness added for F01/F02/F03/F05; latest-head run is still required to confirm passing evidence
- [x] Acceptance harness added at `scripts/test-stage1-baseline.ts` and wired into `validate-pr.yml`; it runs only against the local CI server and guarded disposable PostgreSQL database
- [x] F01/F02/F03/F05 acceptance suites passed on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b` and emitted evidence values
- [x] F01/F02/F03/F05 reproductions and target assertions captured in the disposable CI workflow logs
- [x] Paid persistent staging not provisioned; no-cost GitHub Actions disposable PostgreSQL is the selected implementation verification path
- [x] Non-negative line-extension tie rule fixed as exact round-half-up
- [ ] Remaining measured-unit increments reviewed and finalized
- [ ] Deployed staging reproductions for F01/F02/F03/F05 (deferred; no isolated staging environment is provisioned)
- [ ] F11/F13/F14/F15 verification evidence
- [x] PR #556 application validation, security analysis and focused workflows passed on candidate SHA `9fba79685966e8e25b745568a9cdbe8cd7a54c6b`
- [ ] Independent human review (none recorded as of this update)
- [ ] Final workflow-gate edit validation, merge, production Worker deployment and live GET-only verification

The user has explicitly authorized release to the live Mudaala app. The F05 production migration is complete; the remaining path is final CI for the commit-marker release gate, then a marked squash merge to `main`, the existing production deployment workflow, and its read-only health/asset/auth checks with automatic rollback on failure. Independent human review and deployed-staging qualification remain unrecorded/deferred; neither is represented here as completed.
