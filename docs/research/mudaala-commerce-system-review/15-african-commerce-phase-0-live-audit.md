# Mudaala African Commerce Intelligence — Phase 0 Live Audit
## Read-only repository, production schema and aggregate catalogue assessment

**Audit date:** 30 December 2026  
**Scope:** Phase 0 of `MUDAALA_AFRICAN_COMMERCE_INTELLIGENCE_SPEC.md`  
**Mode:** Read-only. No production writes, schema changes, migrations, application changes or deployments were performed.  
**Database inspected:** Active healthy Mudaala Supabase PostgreSQL project in eu-west-2.  
**Important limitation:** This is a production schema and aggregate-data snapshot plus a static repository-code review. It is not a full independent security penetration test, financial audit, merchant verification exercise or statistically representative market study.

---

## 1. Executive assessment

Mudaala already has several valuable foundations for the proposed African Local Commerce Intelligence (LCI) system:

- Public product listings and shop identities.
- A structured hierarchical taxonomy with category-specific attributes.
- Buyer-owned preference signals and a deterministic recommendation engine.
- Optional user-requested proximity.
- Privacy-preserving product exposure aggregates.
- Merchant-maintained operational inventory, stock movements and recorded sales.
- Buyer confirmation capability for seller-entered sales.
- Shop collections and showroom items.
- A price-trend process that calculates category/unit/currency medians.
- A consumer order/event schema foundation and an idempotent order-event helper.

The main problem is not that Mudaala lacks every component. The problem is that several useful systems are **not yet connected by reliable shared facts**.

The highest-impact findings are:

1. **Availability is too uncertain for strong availability-aware recommendations.** Of 53 active public offers, 43 are marked UNKNOWN and have no availability confirmation timestamp. The remaining ten marked IN_STOCK or AVAILABLE_ON_ORDER were all last updated more than seven days ago.
2. **Operational stock is disconnected from public listings.** There are 14 tracked BusinessProduct records, but none is linked to a Listing. A healthy stock ledger therefore cannot currently drive public listing availability.
3. **The current catalogue is too skewed to represent the proposed household-commerce mission.** Clothing and electronics dominate. Food/grocery has five listings, farm produce one and home/kitchen one in the 59-listing snapshot.
4. **The catalogue's geographic coverage is highly concentrated and partly ambiguous.** Of 53 active offers, 38 are listed in Kampala and 13 use the location value “Other”; the latter belong to two shops. Gulu and Iganga have one listing each.
5. **The taxonomy has structure but almost no population coverage and no local alias layer.** The code contains approximately 64 nodes, but only 14 listings have a taxonomy ID. There is no locale-aware alias dictionary in the current taxonomy module.
6. **Discount claims are not supported by item-level price history.** Twenty-four listings have a compare-at price higher than the current price, but the existing PriceSnapshot model is a market median by category/unit/currency—not a record of an individual listing's former price.
7. **The existing buyer recommendation engine is not yet household-value or fulfilment-aware.** It uses intentional buyer signals, freshness, proximity, exposure correction and buyer-confirmed sales. Candidate retrieval does not currently include price, unit, quantity, taxonomy attributes or availability as ranking features, and the shared public eligibility predicate does not filter out unknown/stale availability.
8. **There is not yet enough buyer-confirmed transaction evidence for outcome learning.** There are 12 Sale rows (six completed and six voided), but zero buyer-confirmed sales and zero SaleConfirmation rows. All 12 sales are unattributed and none is linked to an enquiry.
9. **Shop collection infrastructure exists but is unused in the live catalogue.** There are three active ProductCollection records and zero ProductCollectionItem records.
10. **The consumer order model is only a foundation in the live product.** CommerceOrder, CommerceOrderItem and CommerceOrderEvent all have zero rows. The repository contains a status-transition/event helper, but code search found no application route creating or updating consumer orders and no application call site for appendCommerceOrderEvent.

**Decision:** Do not tune a complex household-value ranking model yet. First repair the data connections and truth contracts: availability, listing-to-stock mapping, money semantics, location normalization, promotion evidence and the relationship between enquiries, sales and buyer confirmation. These are prerequisites for trustworthy ranking.

---

## 2. Method and evidence boundaries

### Sources inspected

Repository:
- `prisma/schema.prisma`
- `src/lib/buyer-recommendations.ts`
- `src/app/api/recommendations/route.ts`
- `src/lib/listing-analytics.ts`
- `src/app/api/listings/impressions/route.ts`
- `src/lib/product-taxonomy.ts`
- `src/lib/listing-visibility.ts`
- `src/lib/price-trends.ts`
- `src/lib/commerce-order-events.ts`
- `src/lib/product-collections.ts`
- `src/components/commerce/listings-browse.tsx`
- `src/components/commerce/home-view.tsx`
- `src/app/s/[code]/page.tsx`
- Relevant Prisma migrations and design documents.

Production:
- Supabase project status and PostgreSQL version.
- Public schema table inventory, row counts, key columns and RLS-enabled state for relevant tables.
- Applied migration list.
- Supabase security/performance/health advisor results.
- Aggregate-only SQL across listings, shops, stock, sales, enquiries, collections, price snapshots, orders and exposure.

### Privacy and integrity

Only aggregate metrics and schema/catalogue metadata were queried. No buyer names, merchant names, phone numbers, email addresses, message bodies, exact shop coordinates, addresses, passwords, tokens or other customer-identifying records were retrieved. No production rows were changed.

### Confidence labels

- **Observed production fact:** returned by read-only production catalogue/aggregate queries.
- **Observed repository fact:** confirmed in the inspected source or schema.
- **Interpretation:** engineering conclusion based on the observed facts; must be validated during implementation.
- **Unknown:** not established by this audit.

---

## 3. Production environment and database baseline

| Measure | Observed |
|---|---:|
| Supabase project status | ACTIVE_HEALTHY |
| PostgreSQL | 17.11.0.002 |
| Region | eu-west-2 |
| Public tables | 78 |
| Applied migrations | 66 |
| User records | 62 |
| BusinessProfile records | 35 |
| Listing records | 59 |
| ListingExposureDaily rows | 429 |
| CommerceOrder records | 0 |
| CommerceOrderItem records | 0 |
| CommerceOrderEvent records | 0 |

The relevant production tables inspected reported RLS enabled, including Listing, BusinessProfile, BusinessProduct, Sale, SaleItem, SaleConfirmation, PriceSnapshot, ListingExposureDaily, ProductCollection, ProductCollectionItem, Enquiry and the CommerceOrder tables.

The 66 applied migrations end with:
- `20261226162144 commerce_order_event_foundation_20261226110000`
- `20261226163633 commerce_order_event_runtime_privilege_hardening_20261226170000`

This confirms that the order/event foundation is present in the live database. It does not confirm a functioning checkout or fulfilment journey.

### Supabase advisor findings

At warning severity, the current advisor returned two findings:

1. **Security warning:** `public.prevent_commerce_order_event_mutation` has a mutable function search_path. Review and set a fixed, safe search_path.
2. **Performance warning:** two WorkflowTask RLS policies re-evaluate auth/current-setting expressions per row. Supabase recommends wrapping the function call in a scalar SELECT where appropriate.

These are not evidence of an LCI-specific compromise. They should be tracked in the platform security/performance backlog and closed with tests.

---

## 4. Catalogue quality and product coverage

### 4.1 Listing completeness

All 59 current listings were non-seed records.

| Field | Listings with value | Coverage |
|---|---:|---:|
| Usable photo array (non-empty) | 58 / 59 | 98.3% |
| Positive current price | 57 / 59 | 96.6% |
| Unit | 54 / 59 | 91.5% |
| Quantity | 45 / 59 | 76.3% |
| Taxonomy ID | 14 / 59 | 23.7% |
| Non-empty attributes JSON | 9 / 59 | 15.3% |
| Brand | 19 / 59 | 32.2% |
| Model | 0 / 59 | 0% |
| Description at least 30 characters | 49 / 59 | 83.1% |
| County/location field non-empty | 59 / 59 | 100% |
| Area field non-empty | 58 / 59 | 98.3% |

There are three priced listings with no unit value. No listing with a positive quantity lacked a unit.

The absence of model data is not automatically a defect across the entire catalogue; model is only relevant to particular categories such as electronics. The relevant gap is the lack of category-specific completion coverage for product families where model, size, condition, brand, material or compatibility materially affects matching.

### 4.2 Current category mix

The 59 records are distributed as follows:

| Legacy category | Listings |
|---|---:|
| Textiles / clothing | 27 |
| Electronics | 12 |
| Other | 9 |
| Food / groceries | 5 |
| Services | 4 |
| Home / kitchen | 1 |
| Farm produce | 1 |

The public catalogue is currently weighted toward clothing and electronics. It does not yet have enough food, household staples, home/kitchen or farm-produce depth to justify presenting a broad “household essentials” feed as though it has representative supply.

**Implication:** household-value merchandising should not be manufactured through algorithmic weights. The next commercial activity should build real supply and reliable data in selected high-demand local categories and market areas. Only then should ranking allocate those shelves.

### 4.3 Current listing states

| Listing state | Type | Count |
|---|---|---:|
| ACTIVE | OFFER | 53 |
| ACTIVE | REQUEST | 2 |
| ARCHIVED | OFFER | 1 |
| EXPIRED | OFFER | 3 |

The active public offer count is therefore 53, before any additional LCI evidence/confidence rules are applied.

---

## 5. Geographic supply and shop coverage

### Shop profile fields

| Measure | Shops |
|---|---:|
| Shop profiles | 35 |
| Active, storefront enabled | 35 |
| Profiles with county | 32 |
| Profiles with area | 32 |
| Profiles with coarse coordinates | 15 |

### Active public offer locations

| Listing location value | Active offers | Shops |
|---|---:|---:|
| Kampala | 38 | 15 |
| Other | 13 | 2 |
| Gulu | 1 | 1 |
| Iganga | 1 | 1 |

The 13 listings marked “Other” are a material locality-quality issue. A generic “Other” value prevents useful district/town discovery, delivery-zone analysis and geographic fairness segmentation.

Across 35 shops:
- 19 have at least one active public offer.
- 16 have no active public offer at the audit timestamp.
- 12 shops have 1–2 active offers.
- 4 shops have 3–5 active offers.
- 3 shops have more than 5 active offers.
- The maximum observed active offers from one shop is 10.

**Interpretation:** local discovery is currently a Kampala-heavy network with sparse observed presence outside Kampala and two ambiguous “Other” shop clusters. It is not yet a balanced national catalogue. Do not infer that Uganda's wider merchant market has the same composition; this is Mudaala's current supply snapshot.

### Design response

Preserve three separate concepts:
1. **Discovery scope:** nearby, named town/district, all Uganda, or a supported regional market.
2. **Seller location:** the seller's declared place/landmark and optional coarse shop point.
3. **Serviceability:** a separately confirmed collection/delivery option and quote.

A Kampala buyer searching for a named Kamuli shop must be able to find that shop. The system should not imply that it can deliver to Kampala unless a seller or approved partner confirms the service.

Do not force GPS or precise address capture for basic discovery.

---

## 6. Availability and stock connection

### 6.1 Public listing availability

Among the 53 active public offers:

| Availability state | Count | Evidence age |
|---|---:|---|
| UNKNOWN | 43 | No availability timestamp |
| IN_STOCK | 5 | All updated more than 7 days ago |
| AVAILABLE_ON_ORDER | 5 | All updated more than 7 days ago |
| OUT_OF_STOCK | 0 | None currently recorded |

Therefore:
- 43/53 (81.1%) have unknown availability.
- The ten listings with a known status all have stale availability timestamps (>7 days).
- Zero active public offers had an availability update in the last seven days at audit time.

The wider 59-listing set has 46 UNKNOWN records and 45 with no availability timestamp; the difference from the active-offer figures is explained by two active requests and older/non-active listings.

**Interpretation:** the current catalogue does not provide a credible “available now” signal at marketplace scale. Ranking should not reward stale IN_STOCK status as if it were current inventory.

### 6.2 Operational inventory

| Measure | Observed |
|---|---:|
| BusinessProduct rows | 14 |
| Track inventory enabled | 14 |
| Tracked products with positive stock | 13 |
| Products linked to a public Listing | 0 |
| Correct-owner listing links | 0 |
| StockMovement rows | 55 |
| Stock movements in last 30 days | 55 |
| Distinct products with a stock movement | 13 |
| Distinct sales with stock movement | 12 |

The stock ledger is active, but the public catalogue is not linked to it.

This is the most important data relationship to solve before using stock-backed availability.

**Do not auto-link products based on fuzzy name similarity.** A mistaken link can show the wrong stock, price or product variant to buyers and can cause future order errors.

### Required relationship workflow

1. Inspect merchant-owned BusinessProduct records and active public listings.
2. Generate a merchant-only suggested-match review list using owner ID, normalized name, unit, category, brand/model and optional SKU.
3. Require the merchant or authorized operator to approve an exact mapping.
4. Enforce that both records have the same owner.
5. Keep the mapping optional; not every public listing needs operational inventory tracking.
6. When linked, derive stock evidence from the BusinessProduct/StockMovement source of truth.
7. Preserve Listing availability as the public seller claim where stock is not tracked.
8. Add unlink/change audit history and test that a stock movement affects only the linked listing/variant.

---

## 7. Taxonomy, units and local vocabulary

### Current taxonomy

The `src/lib/product-taxonomy.ts` bootstrap contains approximately:
- 64 taxonomy nodes.
- 16 top-level nodes.
- Stable IDs and parent relationships.
- Optional category-specific attributes.

It explicitly describes itself as a bootstrap catalogue. It is not yet a merchant-managed taxonomy system.

No locale-aware alias layer was found in the module. It does not currently define a first-class reviewed dictionary for Luganda, Swahili, local market expressions, common misspellings or transliterations.

Only 14 of 59 listings currently have a taxonomy ID.

### Why this matters

The architecture cannot normalize product names or compare products across informal units merely because it has a category tree. The buyer may call an item by a local name, while the merchant uses a different English label. A “heap”, “bunch”, “basket” or “sack” must not be converted to a standardized mass unless its actual quantity is known.

### Phase 1 response

Start with a versioned local data dictionary:
- canonical taxonomy ID and parent;
- localized display labels;
- reviewed aliases by locale;
- common spelling/transliteration variants;
- allowed attribute definitions;
- valid unit dimensions and conversion rules;
- review status and source/provenance.

Do not automatically publish machine-generated translations. Use real seller/buyer vocabulary and human review.

Prioritize taxonomy/attribute completion for the actual catalogue's highest-supply categories first (clothing and electronics), while deliberately recruiting and structuring additional food, household and agricultural supply before creating high-visibility household shelves.

---

## 8. Pricing, unit comparison and offer integrity

### 8.1 Monetary representation

The live schema retains mixed numeric types:
- Listing.price and Listing.compareAtPrice: PostgreSQL double precision / Prisma Float.
- ListingVariant.price and stockQuantity: double precision / Float.
- BusinessProduct sellingPrice/costPrice/stockOnHand: numeric / Decimal.
- SaleItem quantities/prices/line totals: numeric / Decimal.
- CommerceOrder totals and order-line amounts: numeric / Decimal.
- PriceSnapshot medianPrice: double precision / Float.

This is a known schema-audit issue. It matters now because the proposed LCI system needs comparable prices, basket totals, landed costs, bundles, promotion savings and contribution margin.

**Do not perform commercial money comparisons using binary floating-point.** Before making authoritative price/basket calculations, define a currency-aware money contract and perform a compatibility-safe migration after auditing every reader/writer and existing value. UGX is ordinarily represented in whole shillings; other future currencies need currency-specific precision.

### 8.2 Existing compare-at prices

- 24 of 59 listings have compareAtPrice higher than current price.
- The numerical relationship is structurally valid for all 24.
- This is not proof that the reference price was actually charged.

### 8.3 PriceSnapshot meaning

The existing PriceSnapshot is a daily aggregate:
- date,
- category,
- unit,
- currency,
- median asking price,
- independent seller sample size.

The production database currently contains one snapshot:
- date: 2026-12-30,
- category: textiles-clothing,
- unit: piece,
- seller sample size: 5.

The code in `src/lib/price-trends.ts` deliberately computes seller medians from eligible active offers and requires at least five independent sellers. This is useful market-context data.

It is **not per-listing price history**. It cannot validate that a specific seller's compareAtPrice was a genuine previous price.

### Required offer data foundation

Before using “verified discount” or percentage savings:
1. audit whether any existing per-listing price observation is persisted (PriceSnapshot is not such a record);
2. create a prospective, timestamped item-level price observation if no equivalent record exists;
3. preserve the price, currency, sale unit, quantity basis, listing/variant and source;
4. define a price-history policy and correction/audit behavior;
5. calculate savings only against a comparable, supported reference price;
6. distinguish discount, bundle, multi-buy, volume price and introductory price;
7. account for fulfilment cost when communicating net buyer savings.

Until then, products may show their current price or seller-provided offer details, but must not be called independently verified discounts.

---

## 9. Sales, enquiries and outcome evidence

### Sales data

| Measure | Observed |
|---|---:|
| Sale rows | 12 |
| COMPLETED | 6 |
| VOIDED | 6 |
| SaleItem rows | 18 |
| Merchants with recorded sales | 6 |
| Distinct products in SaleItem | 18 |
| Buyer-confirmed Sale rows | 0 |
| SaleConfirmation rows | 0 |
| Sales linked to an enquiry | 0 |
| Sales attributed to Mudaala enquiry | 0 |
| Sales with WALK_IN attribution | 0 |
| UNATTRIBUTED sales | 12 |

The merchant sales/stock ledger is functioning enough to hold records and stock movements. But none of the current sales has buyer confirmation or enquiry attribution.

The recommendation engine correctly gives stronger weight to buyer-confirmed purchases rather than treating a merchant-entered sale or click as a verified purchase. With zero buyer-confirmed sales currently recorded, its confirmed-purchase signal is not yet supported by production data.

### Enquiries

| Measure | Observed |
|---|---:|
| Enquiry rows | 6 |
| OPEN | 6 |
| RESOLVED | 0 |
| CANCELLED | 0 |
| Created in last 30 days | 3 |

This is a small sample. It should be treated as a workflow/data-quality baseline, not as representative conversion performance.

### Required response

- Preserve the distinction between enquiry, merchant reply, reported sale, buyer-confirmed sale, payment confirmation and successful fulfilment.
- Improve supported sale attribution to the originating enquiry where the evidence exists.
- Use seller-entered records only as seller-reported commercial evidence.
- Use buyer confirmation only through the existing verified confirmation flow.
- Do not use absent buyer confirmation as proof that no sale occurred; unknown must remain unknown.
- Add explicit correction/dispute paths and exclude disputed/voided records from confirmed outcome learning.

---

## 10. Exposure, discovery quality and merchant concentration

### Exposure telemetry

The current privacy-preserving ListingExposureDaily table contained:

| Measure | Observed |
|---|---:|
| Aggregate exposure rows | 429 |
| Distinct listings exposed | 55 |
| First recorded day | 2026-12-16 |
| Latest recorded day | 2026-12-30 |
| Total impressions | 1,095 |
| Total opens | 16 |
| Distinct surfaces | 4 |
| Shops with at least one exposed listing | 18 |

This is about a 1.46% recorded open-per-impression ratio over the full aggregate window. It is a diagnostic ratio, not a statistically reliable product CTR or unique-buyer rate. An open is not a purchase.

### Shop exposure concentration

When product exposure was rolled up by listing owner:
- 18 shops had at least one recorded exposure.
- The top three shops received 68.31% of aggregate impressions.
- Exposure HHI was 0.1861.
- Mean impressions per exposed shop: 60.83.
- Maximum impressions to a single shop: 316.

This is a descriptive concentration baseline, not proof that the current ranking is unfair. The result needs to be normalized against eligible relevant supply, catalogue depth, category, position and serviceable demand. The total sample is small and covers only about two weeks.

### Position observations

On Browse:
- position bucket 1–4: 393 impressions and 8 opens (2.04% recorded open/impression);
- position bucket 5–12: 274 impressions and 1 open (0.36%);
- position bucket 13–24: 10 impressions and 0 opens.

The small number of opens means these rates should not be used to set final position weights. Continue measuring.

### Current code behavior and measurement caveat

The impression route:
- accepts batches up to 24 events;
- validates surface and coarse position bucket;
- revalidates listing public eligibility;
- ignores admin traffic;
- rate-limits ingestion;
- records no viewer, session, device or IP identifier;
- only accepts events after the client has observed at least 50% visibility for at least one second.

This privacy design should be preserved.

The current buyer recommendation route caps candidate retrieval at 300, sorts those candidates by refreshedAt, and calculates seller exposure only from those candidate rows. At the present 59-listing size this is not a material truncation issue. At scale, however, it will not represent a merchant's complete catalogue exposure if some of that merchant's listings fall outside the candidate pool.

**Required improvement:** fairness calculations should use a consistent aggregate over the eligible catalogue/surface/time window, or a documented approximation whose scope is explicit. Do not claim “seller impressions” are catalogue-wide when they are only calculated from the current 300-candidate batch.

---

## 11. Existing recommendation and storefront surfaces

### Existing buyer recommendation

The deployed recommendation engine is deterministic and explainable. It currently uses:
- category interest with a 30-day half-life;
- saved-product similarity;
- saved searches;
- followed shops;
- recent enquiries;
- buyer-confirmed purchase similarity;
- optional, request-only buyer coordinates when Near me is selected;
- listing freshness;
- bounded exposure correction;
- a small buyer-confirmed-sale contribution;
- seller interleaving.

The API retrieves at most 300 recent active public offers and ranks them. The selected candidate fields do not currently include:
- price,
- currency,
- sale unit,
- quantity,
- taxonomy ID,
- category-specific attributes,
- availability status,
- availability update time,
- seller-confirmed stock source,
- delivery/collection serviceability or quote.

The shared `activePublicOfferWhere` predicate currently enforces active state, non-expiry, OFFER type and public owner visibility; it does not filter UNKNOWN, stale or OUT_OF_STOCK availability. The live catalogue currently has no OUT_OF_STOCK listings, but code-level eligibility should be expanded before promising an “available now” recommendation surface.

### Current Browse surface

The public root route is a SPA shell that renders the active view. Browse currently includes:
- product search and filtering;
- Everything / Products & services / Shops scope;
- locality and Near me behavior;
- buyer “Picked for you” / “Fresh picks” recommendations;
- recently added and Daily Drop shelves;
- standalone showroom and merchant media discovery;
- compact shop discovery/sampling;
- category-oriented product/shop groupings.

The code includes a featured-shop rotation helper. This is a shop spotlight/rotation policy, not evidence of a calculated featured-product hero policy.

No dedicated product-hero candidate-selection engine or policy module was found in the inspected Browse/home code. A future hero should therefore be built as a new surface policy using the shared LCI candidate pipeline—not by randomizing existing product cards.

### Signed-in Home dashboard

`HomeDashboard` is a signed-in workbench containing the merchant/buyer dashboard, nearby offers, freshness reminders, price trends, market movers and saved searches. It is not the same surface as an anonymous marketplace product hero.

### Shop storefronts and collections

The public shop page:
- uses stable shop code URLs;
- loads the shop's active listings;
- groups products by existing taxonomy node or legacy category;
- supports ProductCollection;
- displays only currently eligible collection items.

The production database has three active collections but zero collection items, so merchant-curated product collections are not yet populated.

---

## 12. Order, payment and fulfilment boundary

The live schema has CommerceOrder, CommerceOrderItem and CommerceOrderEvent with:
- seller/buyer association,
- order and payment status fields,
- item price/quantity snapshots,
- pickup/seller-delivery/independent-courier method field,
- promised timing fields,
- event lifecycle records.

The repository also has `src/lib/commerce-order-events.ts`, an allowed state-transition map, deduplication key and event append helper.

However:
- there are zero production order rows;
- there are zero production order-item rows;
- there are zero production order-event rows;
- repository search found the helper and its unit tests but no application call site for appendCommerceOrderEvent;
- code search found no consumer order API route creating/updating CommerceOrder;
- no production payment-provider webhook integration or courier dispatch/proof workflow was established by this Phase 0 review.

The repo contains payment-provider due-diligence and security design documents, but research/due-diligence guidance is not a provider integration.

**Conclusion:** current checkout, settlement, dispatch, return/refund and reconciliation should be treated as future separately gated work. Do not make recommendations or UI claims that imply these capabilities are operational.

---

## 13. Priority findings and implementation order

### P0 — prerequisites for trustworthy LCI

| ID | Finding | Required work | Reason |
|---|---|---|---|
| P0-01 | Public availability stale/unknown | Seller reconfirmation and confidence/provenance policy; use conservative labels | Avoid recommending goods as available when supply is unknown |
| P0-02 | Inventory not linked to listings | Merchant-approved exact Listing ↔ BusinessProduct mapping | Connect existing stock ledger without false product associations |
| P0-03 | Mixed Float/Decimal money | Audit all readers/writers; define currency-aware money contract; plan safe migration | Required for unit prices, baskets, landed cost and offer savings |
| P0-04 | Ambiguous localities | Replace/qualify “Other”; preserve seller-entered landmark; add normalized administrative values | Needed for useful local discovery and geography-aware fairness |
| P0-05 | No buyer-confirmed sales | Improve supported enquiry-to-sale attribution and buyer confirmation collection | Outcome learning must use evidence, not invented sales |
| P0-06 | Measurement sample small and exposure rollup bounded | Build aggregate eligibility-normalized exposure baseline; fix catalogue-wide calculation | Prevent inaccurate fairness decisions |

### P1 — merchandising foundations

| ID | Finding | Required work |
|---|---|---|
| P1-01 | Taxonomy coverage 14/59 | Backfill with merchant review; prioritize the top real catalogue categories |
| P1-02 | No local alias dictionary | Versioned locale aliases and human review for local vocabulary |
| P1-03 | Category attributes sparsely populated | Category-specific required/optional attribute coverage; do not require irrelevant fields |
| P1-04 | PriceSnapshot is not listing history | Prospectively record item-level price observations before claiming verified discounts |
| P1-05 | Shop collections empty | Pilot a single merchant-selected featured collection using existing ProductCollection |
| P1-06 | No calculated product hero policy | Design the product hero as a surface policy after eligibility and supply-quality gates |

### P2 — only after the facts are dependable

- Household basket planning and cross-shop comparisons.
- Service-area and delivery-quote intelligence.
- Scheduled/consolidated fulfilment.
- Payment-provider integration and settlement reconciliation.
- Courier dispatch, proof of delivery, returns/refunds and dispute resolution.
- Contextual bandits or learning-to-rank.

---

## 14. Recommended first implementation slice

The safest first code slice after Phase 0 is **Local Catalogue Truth**, not a new AI model.

### Slice 1A — availability truth
- Revalidate current listing status before a seller-facing availability reconfirmation flow.
- Show “Availability not confirmed” for UNKNOWN.
- Add a clear “Updated X ago” indicator for seller-confirmed states.
- Define category-specific freshness windows as initial, testable configuration.
- Keep UNKNOWN distinct from OUT_OF_STOCK.
- Do not treat AVAILABLE_ON_ORDER as in-stock.
- Avoid a hard migration unless provenance requires it.

### Slice 1B — approved inventory mapping
- Build a read-only merchant-only list of candidate Listing/BusinessProduct matches.
- Provide explicit merchant confirmation of mapping.
- Enforce same-owner and exact association.
- Recompute availability from stock only when mapped and tracked.
- Test sale, void, stock adjustment and archive behavior against the linked listing.

### Slice 1C — monetary foundation
- Audit every write/read path for Listing.price, compareAtPrice, ListingVariant.price, BusinessProduct prices, SaleItem, CommerceOrder and PriceSnapshot.
- Define integer minor-unit or Decimal handling and currency precision.
- Produce a compatibility/backfill plan.
- Do not execute DDL until full reader/writer compatibility and rollback are reviewed.

### Slice 1D — local category and location data
- Backfill taxonomy IDs from existing category/title/attributes only where the match is clear; send ambiguous cases to merchant review.
- Establish a normalized location dictionary while preserving original seller wording.
- Prioritize high-supply categories and selected pilot areas; add food/household supply only through real merchants.

### Slice 1E — honest offers
- Hide unsupported percentage-off claims or render them as seller-provided price context until evidence supports a verified discount.
- Audit PriceSnapshot and implement prospective listing-level price observations.
- Keep bundle savings separate from per-item price reductions.

**Release gate:** no recommendation score weights are changed until this slice has tests and a before/after catalogue-quality report. A later hero implementation should then consume the resulting eligibility/value features.

---

## 15. Phase 0 completion checklist

- [x] Confirmed active healthy production Supabase project and database version.
- [x] Read production schema inventory and relevant table row counts.
- [x] Read applied migration list.
- [x] Queried privacy-preserving aggregate catalogue completeness.
- [x] Queried category and location distribution.
- [x] Queried availability freshness.
- [x] Queried BusinessProduct/listing link coverage and stock movements.
- [x] Queried sale, buyer-confirmation, enquiry and order counts.
- [x] Queried collection usage and price snapshot coverage.
- [x] Queried aggregate exposure by surface and merchant concentration.
- [x] Inspected recommendation, taxonomy, collection, price and order-event code.
- [x] Identified current UI surface boundaries.
- [x] Recorded advisor warnings.
- [x] No production data/schema/application changes performed.

### Phase 0 outcome

**Complete as a read-only audit.** The next implementation should begin with Local Catalogue Truth (availability, approved inventory mapping, money semantics, taxonomy/location data and promotion evidence). The audit does not authorize a production migration or payment/fulfilment rollout by itself.

---

## 16. Source files

- [African Commerce Intelligence master specification](../architecture/MUDAALA_AFRICAN_COMMERCE_INTELLIGENCE_SPEC.md)
- [Recommendation engine implementation](../../../../src/lib/buyer-recommendations.ts)
- [Recommendation API](../../../../src/app/api/recommendations/route.ts)
- [Product taxonomy bootstrap](../../../../src/lib/product-taxonomy.ts)
- [Listing visibility predicates](../../../../src/lib/listing-visibility.ts)
- [Price-trend service](../../../../src/lib/price-trends.ts)
- [Listing and exposure analytics](../../../../src/lib/listing-analytics.ts)
- [Commerce order event helper](../../../../src/lib/commerce-order-events.ts)
- [Product collection schema](../../../../src/lib/product-collections.ts)
- [Prisma schema](../../../../prisma/schema.prisma)
- [Commerce order foundation migration](../../../../prisma/migrations/20261226110000_order_event_foundation/migration.sql)
- [Commerce order event permission migration](../../../../prisma/migrations/20261226170000_order_event_runtime_privilege_hardening/migration.sql)
