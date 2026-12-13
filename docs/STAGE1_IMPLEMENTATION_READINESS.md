# Mudaala Stage 1 implementation-readiness record

Prepared: 13 December 2026

Status: preparation only. This document does not authorize product implementation, database migrations, production changes, or deployment.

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

PR #556 changes the release trigger to manual-only, removes production account/upload/delete and stateful probes, and leaves only bounded GET release checks. Full customer-facing search, account, photo and mobile checks are moved to manual staging-only workflows. Each requires a GitHub `staging` environment and `STAGING_APP_URL`; production hostnames are rejected before testing. The staging API/photo suite additionally requires `STAGING_ADMIN_SHOP_ID`.

These changes do not change application behavior. They are not merged and have not been deployed.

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

Persistent Supabase staging is not approved and will not be created. The quoted development-branch compute estimate was $0.01344/hour (approximately $9.81 for 30 days of continuous runtime). No branch was created and no charge was incurred. The first test and implementation-readiness work will use the disposable GitHub Actions PostgreSQL service instead.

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

The unresolved increments are deliberately not inferred from the DB's Decimal(14,3) columns. Any future change should include seller-facing unit labels, UI steps, API validation and tests together.

Context-specific maximums remain separate (for example current business quantities up to 10,000,000 and buyer basket/enquiry quantities up to 99). A single global max must not replace route-specific safety limits.

### Rounding tie rule — proposed

For non-negative monetary values, use exact decimal arithmetic and **round half up** when a final whole-UGX line amount is required. Do not use binary floating-point to determine whether a value has permitted decimal places. Example: 12.345 UGX rounds to 12 UGX under half-up only if the agreed source value is truly in three decimals; in public sale pricing the unit price remains whole UGX, and fractional products arise through quantity, not a fractional unit price.

Internal operational costs remain a separate two-decimal domain. Do not round a public price, a quantity, a cost and a report total with one shared helper. The treatment of estimated cost-line extensions and gross-profit presentation must be specified alongside the business-records UI before changing those summaries.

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
- Wholesale minimum quantity and pack increment: both conform to the product unit; actual order quantity must be at least the minimum and an exact multiple of the programme's pack increment. The pack increment is a commercial multiple (for example 6 pieces), not the base precision step.

The unit policy should live in one dependency-free module imported by validators and calculations. UI controls may guide users, but API and database transaction boundaries remain authoritative.

## First implementation slice: approved scope candidates

No product fixes are implemented in this preparation PR. The proposed first slice remains F01, F02, F03 and F05 only.

### F01 — preserve showroom sections and photos

Current source revalidation:
- Edit page initializes only the first section.
- Save payload always sends an empty or one-section array.
- Backend PATCH replaces section content when `sections` is present; omitted sections are preserved.
- The API schema accepts up to 8 sections.

Candidate correction:
- Change the editor model from one heading/body pair to an ordered array of up to 8 section editor records; include `photoUrl` in the client type and state.
- Initialize every existing section, including its original photo URL. Do not infer that an omitted photo means removal.
- Each editor record gets a stable client-only key for React rendering; do not add a database field or change the public section JSON shape for this fix.
- Provide minimal controls to edit each section's heading/body/photo, add a section up to 8, explicitly remove a chosen section, and move sections up/down. An intentional photo removal sets `photoUrl: null`; an untouched section retains the exact original URL.
- Track whether sections actually changed. Title/colour/logo/cover/gallery/product-only edits omit `sections` from PATCH entirely. Section changes submit the complete ordered array, retaining untouched photo URLs.
- Include the original showroom `updatedAt` as `expectedUpdatedAt` in PATCH. The server performs a compare-and-swap update on id + owner + expected timestamp; zero updated rows returns HTTP 409 with a reload/review message. Do not use read-then-unconditional-write as stale protection.
- Return the newly saved `updatedAt` and keep it as the next expected version. The current page navigates after save, but keep the response contract suitable for a retry/resume flow.
- A 409 must keep the seller's local draft intact and offer a reload/review action; never automatically overwrite the newer server version.
- For older existing showrooms with 0 sections, do not synthesize an empty section until the seller adds one. Draft/published status remains independent.
- Existing sections with photos must be visible as existing assets in the editor; the form should not convert an unedited section photo to null. The editor can upload through the existing moderated upload endpoint and bind the returned URL to that section.

Required staging cases:
- 0, 1, 3 and 8 sections; multiple section photo URLs; title-only edit; brand colour-only edit; cover/logo-only edit; product-link-only edit; explicit section removal; reorder; DRAFT and PUBLISHED; concurrent stale save.
- Compare full persisted section count, order, heading, body and photo URL before and after each edit.

Acceptance:
- Untouched sections and their photo references survive exactly.
- Deletion only occurs from an explicit user action.
- A stale save returns a conflict and retains the newer seller version.

### F02 — unify public discount presentation

Current source revalidation:
- Shared `src/lib/listing-pricing.ts#getListingPriceSummary` floors discounts and suppresses misleading 0% badges; the client commerce detail imports it.
- Server-rendered public share page `src/app/l/[id]/page.tsx` still calculates the percentage with `Math.round`.
- The baseline arithmetic is 14,900 / 20,000: helper returns 25%; public share page returns 26%.

Candidate correction: make every public surface use the shared pricing helper.

Regression cases:
- 14,900 / 20,000 => 25%; 100 / 130 => 23%; 999 / 1,000 => no percentage badge; 1 / 1,000,000 => 99%; 0 / 1,000 => 100%; equal, reversed, null or invalid reference prices => no discount.
- Assert the same output on listing cards, product detail and any shared product presentation.

Acceptance: one arithmetic policy across all buyer-visible surfaces; no misleading 0% badge.

### F03 — exact decimal parsing and arithmetic

Current source revalidation:
- Exact-scale checks using `Math.round(value * 100) === value * 100` exist in `src/lib/business-records.ts`, `src/lib/mvp-affiliates.ts` and `src/lib/wholesale-partnerships.ts`.
- Exact-scale checks using `Math.round(value * 1000) === value * 1000` also exist in `src/lib/basket.ts` and `src/app/api/enquiries/route.ts`, in addition to the business-records, MVP and wholesale schemas.
- The same decimal multiplication pattern rejects some mathematically valid values (for example 0.29 at two places and 1.001 at three places). The baseline harness exercises the live schemas, not only a standalone floating-point example.

Affected path inventory:
- `src/lib/validation.ts`: public Listing prices and compare-at prices are already integer-validated; listing quantity currently has no exact three-place scale guard.
- `src/app/api/listings/[id]/variants/route.ts`: variant selling price is whole-UGX validated, but variant stock quantity has only finite/nonnegative checks; it is not checked against the parent Listing unit.
- `src/app/api/listings/[id]/route.ts`: edits merge Listing `unit` and `quantity`; when the unit changes, existing variant stock quantities must also remain compatible or the unit edit must be rejected. Preserve existing unit immutability rules in business stock records.
- `src/lib/business-records.ts`: one two-decimal `money` schema is shared by `sellingPrice`, internal `costPrice`, and explicit sale `unitPrice`. Reorder threshold, opening stock, stock movement and sale quantity use the floating-point three-place check. Sale request fingerprints also serialize unit price to two decimals.
- `src/app/api/my/business-products/route.ts`: persists `sellingPrice` with `toFixed(2)`; opening stock/reorder level with `toFixed(3)`. The DB Decimal(14,2) can hold whole UGX without a type change; validator and string formatting should enforce that domain.
- `src/lib/basket.ts`: restored customer price is allowed two decimal places although public UGX price is whole; restored quantity has a generic three-place check without validating the snapshotted unit.
- `src/app/api/enquiries/route.ts`: basket enquiry quantity is checked at three places, independent of each fetched Listing unit.
- `src/lib/mvp-affiliates.ts`: the same two-decimal `money` schema is used for commission rates and product subtotal. Commission value/amount are a two-decimal financial domain; product subtotal is a whole-UGX merchandise value. Conversion quantity has a generic three-place check.
- `src/lib/sale-affiliates.ts`: Prisma Decimal arithmetic is already used for quantity/subtotal/commission calculation and half-up two-decimal commission rounding. Preserve this exact-decimal behavior; align productSubtotal with whole-UGX line totals and quantity scale with the sale.
- `src/lib/wholesale-partnerships.ts`: wholesale prices and order minimum thresholds permit two decimal places; minimum quantity and pack increment permit three places. Price and pack/multiple rules need separate treatment.
- `src/lib/merchant-operations.ts`: sale line extension currently uses binary floating-point and rounds to two decimals; persist whole-UGX rounded line amount instead. Quantity and stock movement values serialize to three decimals. Return remaining-quantity and stock arithmetic also use JS Number/epsilon.
- `src/lib/basket.ts#basketSubtotal`: the buyer's basket estimate sums `price * qty` with JS Number and does not round each line before the sum. Both `basket-view.tsx` and `cart-dock.tsx` render this amount; it must use the same exact line-rounding helper as the enquiry basket.
- `src/components/commerce/business-records-panel.tsx`: sale estimate and each preview line use raw JS `quantity * price`; selling-price input offers step 0.01 and sale quantity step 0.001 regardless of unit. The UI controls and preview must match server domain rules.
- `src/app/api/my/business-analytics/route.ts`: PostgreSQL sums stored line totals and calculates gross profit by subtracting `quantity * unitCost`, rounded to two decimals. This is appropriate only after line totals are whole UGX and unit cost remains two-decimal; preserve the existing exact PostgreSQL numeric arithmetic.
- `src/app/api/my/sales/route.ts`: response revenue and gross profit are summed with JS floating-point and `toFixed(2)`; returnable quantity uses floating-point subtraction/rounding.
- `src/app/api/sale-confirmations/[token]/route.ts`: confirmation totals are summed through JS Number before `toFixed(2)`; return an exact whole-UGX total.
- `src/lib/sale-affiliates.ts` and `src/app/api/my/affiliate-conversions/route.ts`: affiliate calculations already use Prisma Decimal for commission and half-up rounding; preserve this exact calculation path while making product subtotals whole UGX.
- Database schema: `Listing.price`, `Listing.compareAtPrice`, and `ListingVariant.price` are Float; `BusinessProduct.sellingPrice`, `SaleItem.unitPrice`, `SaleItem.lineTotal`, `WholesaleProgrammeProduct.wholesalePrice`, and affiliate subtotal/commission fields are Decimal(14,2); `BusinessProduct.costPrice` and `SaleItem.unitCost` are also Decimal(14,2); inventory and sale quantities are Decimal(14,3). Storage types do not enforce the approved domain policy by themselves.

Candidate correction:
- Introduce one dependency-free exact decimal parser/scale utility, then use it consistently in the listed validators and arithmetic paths.
- Parse the canonical decimal input string into scaled integers (BigInt), with explicit scale and range checks. Avoid accepting a JS float then attempting to infer the user's original decimal text.
- Separate whole-UGX sale-price validation from two-decimal internal-cost and commission/payout validation. Do not share one generic `money` schema across these domains.
- Use the unit's approved increment/scale at each quantity boundary; a 0.001 representational scale is not the same as permission to sell 0.001 pieces.
- Apply the approved per-line rule in one exact arithmetic function: compute each line from exact quantity and whole-unit selling price, round the line once to whole UGX under the agreed tie rule, then sum those rounded line values. Reconcile gross-profit computation with separately stored two-decimal unit costs.
- Distinguish selling prices (whole UGX) from internal costs (up to two decimal places); do not apply one generic `money` schema to both.
- Do not silently round excess precision. Reject it.
- Keep public UGX prices whole; keep operational cost precision distinct from selling price precision.
- Keep quantity validation and calculations consistent through UI, API, database conversion, basket restore and sale snapshots.

Required cases:
- Accept 0.29 at two-decimal cost precision.
- Accept 1.001 where a three-decimal measured unit is approved.
- Reject 1.0001 when three places are the limit.
- Reject NaN, infinities, negative values and out-of-range values.
- Verify line rounding and totals with values that expose binary-float and tie-rule differences.

Acceptance: the same canonical decimal is preserved through form, API, persistence and display; no silent precision changes.

### Read-only production compatibility snapshot (13 December 2026)

Aggregate-only SQL inspection returned no customer identifiers or row-level values. It found:
- 14 `BusinessProduct` rows: no fractional whole-UGX selling prices.
- 18 `SaleItem` rows: no fractional whole-UGX unit prices or line totals.
- 41 `Listing` rows: no fractional public prices or compare-at prices.
- 0 `ListingVariant`, 0 `WholesaleProgrammeProduct`, and 0 `AffiliateConversion` rows at inspection time.
- Existing Listing quantities grouped as piece (29), litre (6), kg (3), bag (1), and no unit (2); all stored values were whole numbers at that snapshot.
- Business product inventory was 13 kg products and 1 piece product; SaleItem quantities were 18 kg rows; values were whole at that snapshot.

This is a compatibility observation, not a promise that no merchant will enter fractional measured quantities or internal costs. It does show no currently observed whole-UGX merchandise-price rows require rounding/backfill. Re-run aggregate compatibility checks against the exact pre-migration backup immediately before any future migration.

### F05 — retry-safe initial enquiries

Current source revalidation:
- `src/components/commerce/in-app-enquiry-button.tsx` sends `POST /api/enquiries` with listing/tag/variant/basket/message but no client idempotency key. On a network error it retains the text and lets the shopper press Send again, producing a new logical server write with no stable request identity.
- `src/app/api/enquiries/route.ts` initial POST schema does not accept `clientMessageId`; even if a client adds the field today, Zod strips the unknown field and the handler always creates a new message.
- The initial route writes the message and in-app notification in the same serializable transaction, then sends push after commit. This gives a reliable transaction boundary for adding the idempotency key.
- Follow-up thread messages in `src/app/api/enquiries/[id]/messages/route.ts` accept optional `clientMessageId`, but their prior-message lookup is scoped to the enquiry ID and runs only after the thread is confirmed OPEN.
- The schema's current unique key is scoped to enquiry + sender + clientMessageId.
- Read-only database aggregate inspection found one existing keyed message and no repeated sender/key tuple in that inspected population.

Candidate contract:
- The client generates one UUID per logical initial enquiry and reuses it for retries after timeout/lost response.
- Same key + same canonical request returns the original enquiry/message with a replay indicator.
- Same key + different canonical content returns 409.
- A new key creates a new intentional message even when the text is identical.
- Concurrent retries create exactly one durable message and one notification.
- Notification/push delivery occurs only for the newly created message, not an idempotent replay.
- Lookup for a retry must work even if the first attempt created a new thread and the client never received the enquiry ID.

Selected technical direction:
- Use one sender-global unique idempotency key (`senderUserId, clientMessageId`) across initial WEB enquiries and follow-up messages. A UUID represents one logical submission, not one thread-local message.
- Add nullable `requestFingerprint` to `EnquiryMessage`. Compute SHA-256 over canonical client-supplied fields (listing ID, normalized items/quantities, variant ID, source tag code, message text, and endpoint/submission kind). Do not fingerprint mutable server-derived listing prices/titles or a referral cookie that may change between attempts.
- Replace the current composite unique index with a global unique index on sender + client message ID (NULL keys remain valid for Telegram/legacy rows). Keep one source of truth for the retry lookup; update both initial and follow-up routes together.
- Existing keyed follow-up rows without a fingerprint are legacy records. A collision with one must fail closed (409 unless the old route can prove exact same-thread/body replay); never claim an initial request was the prior message merely because the text matches.
- The initial request fingerprint includes a submission-kind discriminator so an initial enquiry UUID cannot be misread as a follow-up message UUID.
- The initial endpoint authenticates and parses the request, then looks up the sender-global key **before** rate-limit, listing-availability or thread creation work. This lets a retry replay a committed enquiry even if the listing is subsequently fulfilled/expired or the first response was lost.
- The browser's `InAppEnquiryButton` keeps the same UUID and exact request payload after a timeout/network error. If the shopper edits the message or basket/variant context before retry, the client starts a new logical submission with a new UUID. Successful send or explicit dismissal clears the pending key.
- The follow-up messages endpoint also checks the sender-global key before requiring the thread to still be OPEN. A replay of a committed message remains replayable even if the conversation has since been resolved; a new message still requires an OPEN thread.
- Same key + same fingerprint returns the original enquiry, message and first-saved basket/variant snapshot with HTTP 200 and `replayed: true`. Same key + different fingerprint returns HTTP 409.
- A new key creates a distinct message, even with identical text. New thread creation, message insertion, thread context, inbox state and in-app notification are one serializable database transaction.
- The unique-key insert arbitrates concurrent retries. A losing transaction rolls back any thread it attempted to create, reads the winning message by sender-global key, compares fingerprint and returns replay/conflict. Only the winning transaction initiates push delivery; a replay does not create another notification or send another push.
- If the browser loses the response after commit, it retains and retries the same UUID. It must not generate a new UUID on network retry. The UI generates a fresh key only for an intentional new send.

Migration compatibility:
- Read-only inspection found one existing non-null `clientMessageId` row in `EnquiryMessage` and no duplicate sender/key pair in the inspected database. Still perform a duplicate-key preflight query in the target disposable database and immediately before any separately approved production migration.
- The migration must preserve all existing message IDs, enquiry IDs, body, sender, timestamps, delivery state and notification history. Do not backfill unknown fingerprints or rewrite legacy conversation context. Existing null-key messages remain unchanged.

Required tests:
- First-time thread: accept a request, discard the HTTP response after commit, retry with same UUID; assert same enquiry/message ID, one message, one notification and replay status.
- Existing thread: the same retry behavior without a second message/notification.
- Concurrent requests with the same UUID and same fingerprint: exactly one commit, one message and one notification; all successful callers receive the winning result.
- Same UUID with changed listing, message, variant, basket item, quantity or source tag: 409; original record remains unchanged.
- New UUID with identical text: creates a distinct intentional message.
- Retry after listing is fulfilled/expired and after the rate budget is exhausted: committed request still returns prior result and does not create extra state.
- Initial enquiry retry after first transaction created a thread but client did not receive its ID.
- Follow-up message retry using the sender-global key; cross-thread reuse of the same key is rejected.
- Notification deduplication and push-delivery attempt accounting; replay does not initiate a second push.

Acceptance: one logical initial request creates one durable message/notification; intentional distinct submissions remain distinct.

## F04 and F06 boundary

Do not expand variant basket support or add per-message immutable variant snapshots in this first slice. Those alter commercial contracts and require separate design approval. Preserve current exact-option enquiry behavior.

## Verification gates

- F01/F02/F03/F05 tests run first against disposable PostgreSQL and isolated staging fixtures.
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
- [ ] Local API/browser repro scripts added for F01/F02/F03/F05 and run against the disposable database
- [x] Baseline diagnostic harness added at `scripts/test-stage1-baseline.ts` and wired into `validate-pr.yml`; it runs only against the local CI server and guarded disposable PostgreSQL database
- [ ] Latest-head CI run confirms all four baseline reproductions and emits evidence values
- [ ] F01/F02/F03/F05 reproductions and target assertions captured as independent test evidence
- [ ] Persistent Supabase/Worker staging deferred; not a prerequisite for beginning local/CI implementation work
- [ ] F12 measured-unit increments and rounding tie rule finalized
- [ ] Staging reproductions for F01/F02/F03/F05
- [ ] F11/F13/F14/F15 verification evidence
- [ ] PR #556 fully green and independently reviewed

No item marked complete here authorizes production changes. The implementation slice begins only when staging is isolated, the contracts are fixed, and the required regressions are executable.
