# Mudaala Production Evidence and Current System State

**Audit date:** 11 December 2026  
**Repository main commit:** \`7821c0fbfcd62703e0150b5f7787ae947796972f\`  
**Scope:** Read-only code, production database catalog/aggregates and Cloudflare Hyperdrive target.

## 1. What was actually inspected

The deployed Worker configuration uses the \`HYPERDRIVE\` binding. Its Cloudflare Hyperdrive configuration was checked without retrieving credentials; its project-specific target matched the Mudaala Supabase project inspected here. SQL inspection was aggregate-only. No customer names, phone numbers, message bodies or individual account identifiers were read.

This is a point-in-time production snapshot, not a user-journey acceptance test.

## 2. Production database snapshot

| Record or measure | Count |
|---|---:|
| Non-seed accounts | 44 |
| Business profiles | 26 |
| Listings / active listings | 40 / 19 |
| Listing/shop daily analytics rows | 119 / 369 |
| Listing views / shop views | 1,037 / 2,880 |
| Listing call / WhatsApp / share clicks | 1 / 0 / 1 |
| Shop call / WhatsApp / share clicks | 0 / 1 / 0 |
| Enquiries / enquiry messages | 5 / 7 |
| Shop follows / saved products | 5 / 4 |
| Saved searches / category interests | 0 / 7 |
| Business products | 1 |
| Sales / sale items / stock movements | 0 / 0 / 0 |
| Listing variants | 0 |
| Shop search-term aggregates | 0 |
| Merchant growth events | 116 |
| Notifications | 2,258 |
| Wholesale programmes / supplier products / retailer applications | 0 / 0 / 0 |
| Affiliate offers / partnerships / referrals / conversions | 2 / 0 / 0 |
| Merchant media / upload intents | 0 / 0 |
| Shop tags / tag daily-stat rows | 1 / 0 |
| Showroom items / product collections | 5 / 3 |

Views are recorded page views, not unique buyers or qualified impressions. Clicks are actions, not proof a call connected, a message was sent or a sale occurred.

### Security posture

All 67 public tables have RLS enabled. The database reports zero direct table grants to Supabase \`anon\` and \`authenticated\` roles. This is positive database hygiene; route-level ownership and tenant authorization still require their own tests.

## 3. Most important evidence

### Product, catalogue and inventory

Mudaala intentionally separates \`Listing\` (public offer/request), \`BusinessProduct\` (private stock/sales record), \`ListingVariant\`, \`ShowroomItem\`, \`SupplierCatalogueItem\` and \`WholesaleProgrammeProduct\`. These models have different jobs and should not be collapsed indiscriminately.

The gap is their incomplete coordination:
- Only one live BusinessProduct exists, and it is not linked to a Listing.
- There are 19 active listings, but no Sale, SaleItem or StockMovement rows.
- Variant stock and availability are stored separately; the variant design explicitly says they do not reserve/decrement or connect to the BusinessProduct/SaleItem/StockMovement ledger.
- Listing and variant prices use floating-point columns; BusinessProduct and SaleItem use fixed precision.
- Business-product creation currently validates currency as UGX only, while public listings support country/currency configuration.

Sources: [commercial contracts](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/COMMERCIAL_STATE_AND_DISCOVERY_CONTRACTS.md), [product variants](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/PRODUCT_VARIANTS.md), [merchant operations](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/merchant-operations.ts).

### Buyer relationships and discovery

There are 5 shop follows, 4 saved products, 0 saved searches and 7 category interests.

The follow APIs store and return followed shops. But the unqualified Browse ranker is not supplied with the current buyer's follows, saved products, saved searches or category-interest profile. Its live call passes a category and rotation bucket, not buyer area/county, new-shop status or measured exposure count.

The ranker accepts an \`exposureCount7d\` and an \`isNewShop\` signal, but the current call site does not provide them. The exposure-balance term therefore receives the same default for all candidates. Browse fetches a page-sized candidate window before ranking; it does not measure fair exposure across the whole catalogue.

Sources: [discovery ranking](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/discovery-ranking.ts), [listing search](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/listings.ts), [following API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/following/route.ts).

### Search intelligence

The shop product browser debounces searches and calls the server analytics endpoint. The endpoint strips contact details/URLs and stores bounded word-level daily aggregates without retaining raw phrases or buyer identifiers. The production \`ShopSearchTermDaily\` table currently has zero rows: the implementation exists, but no usable demand evidence is present in this snapshot.

Sources: [shop browser](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/components/commerce/shop-product-browser.tsx), [search analytics endpoint](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/shop-search-analytics/route.ts).

### Notifications

The database contains 2,258 notifications, 2,199 unread and 1,742 unread for more than seven days. There are 26 recipients.

Largest types:
- \`GROWTH_CREATE_POSTER\`: 811 total; 788 unread; 611 unread older than seven days.
- \`GROWTH_ADD_FIRST_PRODUCT\`: 516 total; 516 unread; 378 older than seven days.
- \`GROWTH_COMPLETE_PROFILE\`: 234 total; 233 unread; 184 older than seven days.
- \`GROWTH_INACTIVITY\`: 190 total; all unread and older than seven days.

The scheduler has a four-per-day cap, fixed merchant-local quiet window, dedupe keys, snooze and retry logic. But the dedupe key contains the calendar day, so an unresolved reminder can recur on a later day. The quiet window is not configurable by the merchant.

Sources: [Growth Coach scheduler](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/cron/growth-coach/route.ts), [policy](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/growth-coach-policy.ts), [notification lifecycle](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/notification-policy.ts).

### Other systems

- Wholesale programmes, supplier catalogue items and retailer applications are all empty in this snapshot.
- There are two affiliate offers but no recorded partnerships, referrals or conversions.
- Merchant media and upload-intent tables are empty. The Worker configuration keeps media publishing and advertising disabled.
- One shop tag exists, but there are no tag daily-stat rows and no enquiries attributed to a tag.
- The connected PostHog project inspected is a “Default project” with no ingested events. Repository search found no PostHog SDK integration in current main. PostHog is available to us, but Mudaala buyer-journey analytics are not yet flowing there.

## 4. Reconciliation before roadmap decisions

The production database currently has zero sales and stock-movement records. Reconcile this with any historical merchant sales reporting before interpreting it as “merchants are not selling”. Confirm the source and period of every sales number.

The repository's [Master Project Checklist](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/MASTER_CHECKLIST.md) still marks the real signed-in founder/physical-phone My Business acceptance journey as incomplete: product creation, opening stock, sale recording, stock decrement/restock, low-stock alerts, void/reversal, CSV export and navigation.

## 5. Evidence limitations

This audit did not run real merchant/buyer browser journeys, inspect individual customer records, test push display/open on a physical phone, perform penetration testing or execute a backup/restore drill. Database counts are a point-in-time snapshot.