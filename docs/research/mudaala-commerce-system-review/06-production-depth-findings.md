# Mudaala Production Depth Findings

**Audit date:** 11 December 2026  
**Repository:** [isaJrKai/mudaala-cloudflare](https://github.com/isaJrKai/mudaala-cloudflare)  
**Reviewed main commit:** \`7821c0fbfcd62703e0150b5f7787ae947796972f\`  
**Scope:** Read-only review of production Supabase metadata and aggregate counts, current-main code paths, and operating documents.

## 1. Executive finding

Mudaala has substantial commerce capabilities in code. The largest weaknesses are not missing screens. They are incomplete operational use, disconnected records, unmeasured buyer behaviour, stale notifications, and a few places where the written architecture no longer describes the current implementation.

The immediate next step is **prove the existing merchant and buyer workflows with real production evidence**, not add another product surface.

## 2. Production evidence

The inspected Cloudflare Worker uses the \`HYPERDRIVE\` binding. Its configured Hyperdrive origin was checked without retrieving or recording credentials; its project-specific username matched the Mudaala Supabase project inspected below. The database inspection used read-only aggregate SQL. No customer names, phone numbers, account identifiers or message bodies were queried.

### Current database snapshot

| Record or measure | Count |
|---|---:|
| Non-seed accounts | 44 |
| Business profiles | 26 |
| Listings | 40 |
| Active listings | 19 |
| Listing daily analytics rows | 119 |
| Shop daily analytics rows | 369 |
| Listing views recorded in daily aggregates | 1,037 |
| Shop views recorded in daily aggregates | 2,880 |
| Listing call / WhatsApp / share clicks | 1 / 0 / 1 |
| Shop call / WhatsApp / share clicks | 0 / 1 / 0 |
| Enquiries / enquiry messages | 5 / 7 |
| Shop follows | 5 |
| Saved products | 4 |
| Saved searches | 0 |
| Category interests | 7 |
| Business products | 1 |
| Sales / sale items / stock movements | 0 / 0 / 0 |
| Listing variants | 0 |
| Shop search-term aggregates | 0 |
| Merchant growth events | 116 |
| Notifications | 2,258 |
| Wholesale programmes / supplier catalogue items / retailer applications | 0 / 0 / 0 |
| Affiliate offers / partnerships / referrals / conversions | 2 / 0 / 0 |
| Merchant media / upload intents | 0 / 0 |
| Shop tags / tag daily-stat rows | 1 / 0 |
| Showroom items / product collections | 5 / 3 |

The 3,917 combined listing and shop views are recorded page views, **not unique buyers or qualified impressions**. Contact and share clicks are actions, not proof that a call connected, a message was sent or a sale occurred.

### Security posture confirmed

- All 67 public tables have PostgreSQL RLS enabled.
- The inspected database reports zero direct table grants to Supabase \`anon\` and \`authenticated\` roles.
- This is positive database access hygiene. It does not by itself prove every application route has correct tenant authorization; that still depends on route-level checks and negative tests.

### Important data reconciliation

The live project currently contains zero \`Sale\`, \`SaleItem\` and \`StockMovement\` rows, despite a full seller sales workflow existing in code. Treat this as a **data reconciliation and acceptance-test issue**, not evidence that merchants never transact. Confirm that historical sales have not been recorded in another environment, removed, or kept outside this ledger before using sales analytics as a business truth.

## 3. System findings

### A. Product identity, offers and inventory — highest structural priority

Current records have distinct, legitimate jobs:

- \`Listing\`: public offer/request used for discovery.
- \`BusinessProduct\`: private merchant stock and sales record.
- \`ListingVariant\`: buyer-facing option, price and optional variant stock.
- \`ShowroomItem\`: shop presentation.
- \`SupplierCatalogueItem\`: private supplier-side product.
- \`WholesaleProgrammeProduct\`: retailer-facing wholesale offer.

They should not be collapsed into one undifferentiated table. However, the relationships are not yet a complete commercial source of truth.

Evidence:
- The live database has one \`BusinessProduct\`, and it has no \`listingId\` link.
- There are 19 active public listings, but no sales or stock movements in the inspected database.
- The variants API stores \`stockQuantity\` and \`availabilityStatus\` independently. The product-variants design explicitly states that variant stock is not connected to \`BusinessProduct\`, \`SaleItem\` or \`StockMovement\`, and does not reserve/decrement stock or create orders.
- The public Listing and ListingVariant monetary columns are floating-point, while BusinessProduct and SaleItem use fixed-precision numeric values.
- Business-product creation currently validates currency as UGX only, while public listings have country/currency support.

**Depth required:** define a product identity separately from its offers and presentations. A product may be represented by a public listing, showroom entry, wholesale offer or external-channel presentation, but each surface must have explicit ownership, price, unit, currency and availability rules. Link stock only where the merchant has deliberately mapped the physical item and unit. Never infer that a public listing quantity is a stock ledger balance.

The sale service is a useful foundation: it verifies owner-scoped products, checks enquiry ownership, snapshots sale lines, applies idempotency and writes sale/stock changes transactionally. The missing proof is production use and a verified end-to-end merchant workflow.

Code: [merchant operations](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/merchant-operations.ts), [product variants API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/listings/%5Bid%5D/variants/route.ts), [product-variant limits](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/PRODUCT_VARIANTS.md), [commercial contracts](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/COMMERCIAL_STATE_AND_DISCOVERY_CONTRACTS.md).

### B. Buyer relationships and discovery — existing signals are not yet a buyer learning loop

Mudaala already stores follows, saved products, saved searches and category interests. Current counts are small: 5 follows, 4 saved products, 0 saved searches and 7 category interests.

The follow APIs let a buyer follow a shop and retrieve followed shops. The unqualified Browse ranker, however, is not supplied with the signed-in buyer's followed shops, saved products, saved searches or category-interest profile. It is not yet a coherent personalised discovery loop.

The ranking implementation also has an important measurement boundary:
- It ranks only the page-sized candidate window fetched for that Browse page.
- The call site supplies category and a rotation bucket, but not buyer area/county, \`isNewShop\` or measured \`exposureCount7d\`.
- Without exposure counts, the ranker's exposure-balance term is the same default for every candidate.
- There is no persisted qualified impression event for measuring whether eligible shops actually received exposure.

Therefore seller rotation inside a returned page must not be described as measured marketplace-wide exposure fairness.

The operating-principles document already describes meaningful buyer signals—searches, deliberately explored categories, saved items, follows, enquiries and adequately confirmed purchases. These are good principles, but the code path must be connected to those signals before claiming buyer personalisation.

Code: [discovery ranking](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/discovery-ranking.ts), [listing search and ranking call site](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/listings.ts), [following shops API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/following/route.ts), [platform operating principles](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/product/MUDAALA_PLATFORM_OPERATING_PRINCIPLES.md).

### C. Search intelligence — correct privacy design, no live data yet

The shop search component debounces a buyer's query and calls \`POST /api/shop-search-analytics\`. The server:
- normalises the query;
- discards URLs, phone-like strings and contact details;
- retains a bounded set of non-identifying words;
- stores daily search counts and zero-result counts, not the original phrase or buyer identity.

This is a good privacy-conscious pattern. However, the production \`ShopSearchTermDaily\` table currently has zero rows. The pipeline exists in code, but the system does not yet have usable production search-demand evidence.

Code: [shop product browser](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/components/commerce/shop-product-browser.tsx), [shop search analytics endpoint](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/shop-search-analytics/route.ts).

### D. Notifications — measurable relevance and ageing problem

The current database contains:
- 2,258 notifications;
- 2,199 unread;
- 1,742 unread for more than seven days;
- 26 distinct recipients.

The largest types include:
- \`GROWTH_CREATE_POSTER\`: 811 total, 788 unread, 611 unread older than seven days.
- \`GROWTH_ADD_FIRST_PRODUCT\`: 516 total, all 516 unread, 378 older than seven days.
- \`GROWTH_COMPLETE_PROFILE\`: 234 total, 233 unread, 184 older than seven days.
- \`GROWTH_INACTIVITY\`: 190 total, all unread and older than seven days.

There is meaningful engineering behind the scheduler: a maximum of four Growth Coach notifications per local day, scheduled windows, a quiet window from 19:00 to 07:59, dedupe keys, snoozing and push retries. But dedupe keys include the local calendar day, so an unresolved recommendation can be sent again on a later day. Quiet hours are fixed rather than merchant-configurable.

This is a strong signal to deepen notification semantics before creating more notification types. Notifications should be tied to a state change or a useful next action; repeated unresolved reminders should be consolidated, made dismissible, expire or be reissued only on a deliberate cadence. Provider acceptance is not proof that a browser displayed or a person opened a push.

Code: [Growth Coach scheduler](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/cron/growth-coach/route.ts), [Growth Coach policy](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/growth-coach-policy.ts), [notification lifecycle policy](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/notification-policy.ts).

### E. Intelligence and product analytics

The connected PostHog project inspected during this audit is named “Default project” and has no ingested events. Repository search found no PostHog SDK or event instrumentation in the current Mudaala main tree. PostHog is available to us, but it is not currently providing Mudaala buyer-journey analytics.

Mudaala's PostgreSQL daily engagement aggregates are the current source for listing/shop views and contact/share actions. They should remain the commercial system's authoritative evidence; PostHog can complement them with experience analytics after a minimal, privacy-reviewed event plan is implemented. Do not add another analytics vendor yet.

### F. Other commerce networks

The current production database has zero wholesale programmes, supplier catalogue items, retailer applications or partnerships. It has two affiliate offers but zero affiliate partnerships, referrals or conversions. The schema and routes provide useful foundations, but these workflows have not demonstrated operational adoption in this snapshot.

Merchant media and media upload-intent tables are also empty. The Worker configuration keeps media publishing and advertising disabled. Stories, posts and ads should not be switched on just because schema models exist.

## 4. Documentation and implementation drift

The commercial discovery contract says the discovery path retains the full eligible candidate set. The current \`searchListings\` implementation instead fetches a page-sized candidate window before ranking it. Update the documentation or code only after deciding what fairness guarantee Mudaala actually intends to provide.

The broader architecture describes buyer personalisation and exposure fairness as principles. Current production data and call sites do not yet support claims that these are fully operational.

## 5. Prioritised work

| Priority | Work | Completion evidence |
|---|---|---|
| P0 | Reconcile production sales/stock data and validate the real merchant workflow | Founder/merchant completes product creation, opening stock, sale, stock decrement, restock, void/reversal, buyer confirmation and export on a physical phone; DB records reconcile |
| P1 | Define product identity, offer, unit, currency and stock-link contracts | Written state model, migration plan, unit mapping rules, conflict/reconciliation tests; no ambiguous stock claims |
| P1 | Connect buyer signals to discovery deliberately | Verified buyer events, measured impressions, following/saved-interest relevance tests, opt-out/reset and privacy controls |
| P1 | Repair notification lifecycle | Stale backlog policy, state-based dedupe, expiry/consolidation, configurable preferences, delivery/display/open distinctions |
| P1 | Make search intelligence observable | Real shop-search journeys produce safe aggregate rows; zero-result terms are reconciled with actual UI behaviour |
| P2 | Validate wholesale and affiliate workflows with real trading partners | A real application, accepted terms, trade or referral flow, and documented exception handling |
| P2 | Revisit public media publishing only after trust lifecycle is proven | Ownership, quarantine, moderation, publication, expiry and deletion acceptance tests |

The repository's [Master Project Checklist](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/MASTER_CHECKLIST.md) still marks the real signed-in founder/physical-phone My Business acceptance journey as incomplete. That should remain a release-level priority.

## 6. Audit limitations

This was a read-only audit of current-main code, current database catalog and aggregate counts, the Cloudflare Hyperdrive target, and selected system documents. It did not run real user browser journeys, read private customer records, test external provider delivery on a physical device, perform a penetration test or execute a backup/restore drill. Database counts are a point-in-time snapshot.