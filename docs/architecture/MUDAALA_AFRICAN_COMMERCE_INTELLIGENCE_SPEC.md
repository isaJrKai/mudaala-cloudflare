# Mudaala African Commerce Intelligence
## Implementation-ready product and engineering specification

**Status:** Design specification for implementation planning. Documentation only; no production runtime behavior is changed by this document.  
**Prepared:** 30 December 2026  
**Repository:** isaJrKai/mudaala-cloudflare  
**Target:** Uganda first; configurable expansion to East Africa and other African markets.  
**Design principle:** Simple outside, rigorous inside. Connect existing local commerce infrastructure rather than assuming it can be replaced.

---

## 0. Executive decision

Mudaala should build one shared **Local Commerce Intelligence (LCI)** capability that powers product discovery, shop merchandising, offers, search, household shopping missions and—when the relevant commerce workflow is enabled—fulfilment-aware choices.

LCI is not one machine-learning model and not a new marketplace. It is a set of deterministic, explainable domain services using Mudaala's existing merchant identities, listings, collections, buyer signals, stock and sales records, order foundations, location information and aggregate exposure telemetry.

Its job is to answer four questions in order:

1. **Is this candidate truthful and eligible to show?**
2. **Does it match this buyer's stated need and context?**
3. **Can the merchant realistically supply it, and can the buyer reasonably obtain it?**
4. **How should this page be composed so useful products and shops get fair opportunity without repetition?**

The system optimizes for three outcomes together:

- **Household value:** useful product choice, understandable total cost, credible availability and successful receipt or collection.
- **Merchant opportunity:** relevant exposure, qualified connections, completed trade and repeat business, without a popularity-based lockout.
- **Marketplace sustainability:** positive or improving contribution economics per successfully completed commerce journey.

Clicks, impressions, raw order creation and GMV are diagnostic measures, not the north star.

### Decisions to treat as design invariants

1. Relevance and eligibility are gates; fairness cannot rescue an irrelevant, unsafe, deceptive or unavailable product.
2. A buyer's explicit query outranks generic personalization and homepage merchandising.
3. Product price, seller stock, buyer interest, merchant trust and transaction evidence are different facts. Never collapse them into one score.
4. Lack of historical evidence is not evidence of poor quality.
5. The platform must distinguish local discovery, national discovery and delivery serviceability. A location filter must not become a geographic prison.
6. Show a buyer the all-in cost only when the delivery/collection quote is sufficiently grounded. Otherwise disclose that it is an estimate or not yet known.
7. A merchant may curate their shop, but cannot override public eligibility, price integrity, moderation or availability rules.
8. Organic ranking and paid placement remain separate. Payment cannot buy eligibility, trust or an undisclosed organic advantage.
9. No new ML service, shadow catalogue, warehouse network or logistics fleet is required for the first release.
10. Every significant policy is versioned, testable, observable and reversible.

---

## 1. What exists today, and what must not be assumed

This specification was mapped against the repository's current source files and design documents. This is a **static repository review**, not a live production database audit or a claim that every route and workflow has been independently tested.

### Existing foundations to reuse

| Existing capability | Evidence in repository | Correct use in LCI |
|---|---|---|
| Buyer recommendations | src/lib/buyer-recommendations.ts and /api/recommendations | Extend the current deterministic recommendation service; do not build a second buyer profile. |
| Buyer preference signals | CategoryInterest, SavedProduct, SavedSearch, ShopFollow and enquiry records in prisma/schema.prisma | Use account-owned intentional signals; keep guest/general discovery useful. |
| Listing data | Listing model | Continue to use Listing as the public discovery record. It already has category, taxonomyId, brand, model, JSON attributes, price, compareAtPrice, unit, quantity, county, country, area, photos, availabilityStatus, availabilityUpdatedAt, status, publishedAt, refreshedAt and expiry. |
| Shop identity and locality | BusinessProfile | Reuse shop identity, category, county, area, contact information, moderation state and coarse seller location. Do not invent precise addresses. |
| Operational inventory | BusinessProduct and StockMovement | Treat tracked stock as operational evidence only when a listing is explicitly linked to the correct BusinessProduct. |
| Merchant-entered sales | Sale, SaleItem and SaleConfirmation | Distinguish seller-recorded sales, buyer-confirmed sales and platform-processed transactions. These are not equivalent. |
| Shop collections | ProductCollection and ProductCollectionItem | Reuse for merchant-curated storefront collections and manual ordering. |
| Showroom/on-order products | ShowroomItem | Keep showroom availability distinct from public in-stock listings and from tracked inventory. |
| Exposure telemetry | ListingExposureDaily and recordListingExposure in src/lib/listing-analytics.ts | Extend the current aggregate-by-listing/day/surface/position pattern. Do not begin raw person-level impression tracking. |
| Seller and marketplace analytics | ListingDailyAnalytics, ShopDailyAnalytics, MarketplaceSearchTermDaily and merchant insights | Reuse aggregates for seller insights and market demand; preserve privacy thresholds. |
| Ads foundation | AdCampaign, AdCreative and AdDailyStat | Keep sponsored distribution explicitly separate from organic recommendation. |
| Consumer order foundation | CommerceOrder, CommerceOrderItem, CommerceOrderEvent and src/lib/commerce-order-events.ts | Reuse the existing order state/event foundation only after confirming the actual order routes and operational integrations. A schema model or transition helper does not prove payment settlement, courier dispatch, return handling or reconciliation are complete. |

Useful repository references:
- [Recommendation engine design](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/architecture/MUDAALA_RECOMMENDATION_AND_PERSONALISATION_ENGINE.md)
- [Product constitution](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/product/MUDAALA_PRODUCT_CONSTITUTION.md)
- [Platform operating principles](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/product/MUDAALA_PLATFORM_OPERATING_PRINCIPLES.md)
- [Commerce intelligence architecture](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/COMMERCE_INTELLIGENCE_ARCHITECTURE.md)
- [Commerce intelligence database audit](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/COMMERCE_INTELLIGENCE_DATABASE_AUDIT.md)
- [End-to-end commerce workflow review](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/research/mudaala-commerce-system-review/02-end-to-end-workflows.md)

### Known data and contract gaps to address before schema expansion

1. Listing.price and compareAtPrice are Float while BusinessProduct and SaleItem use Decimal. Do not calculate money using binary floating-point. Audit callers and plan a compatibility-safe money representation before making landed-cost, discount or commission calculations authoritative.
2. Listing availability and BusinessProduct stock are separate. A Listing.quantity is not stock-on-hand. Only trust tracked quantity through a verified listing-to-business-product mapping.
3. Listing and ShowroomItem have different meanings. Do not silently merge showroom samples or available-on-order items into an in-stock catalogue.
4. PriceSnapshot exists in the schema, but its coverage, write paths and meaning must be audited before treating it as an authoritative price history.
5. Category strings and taxonomyId exist, but the complete canonical taxonomy, alias coverage and category-specific attribute contract must be verified.
6. ListingExposureDaily currently records product impressions/opens by day, surface and coarse position. It is not enough by itself to measure shop-level opportunity, delivery success or buyer-level causal conversion.
7. The repository's database audit identifies free-form state strings and missing general event/outbox contracts. Validate actual database catalog, grants, RLS and migration history before making changes.
8. The product constitution currently describes the existing experience as discovery/contact-first. The intended longer-term direction is coordinated commerce. Reconcile that product contract with the newer CommerceOrder foundation before implementing payment, fulfilment or return functionality. Do not imply an external payment or delivery integration exists until it is verified.

---

## 2. African operating model: design for local conditions, not stereotypes

Africa is not one market, and Uganda is not one household. The system must use observed or user-stated context, not assumptions about people based on country, neighbourhood, income, language, gender or device.

Relevant Uganda evidence:

- Uganda FinScope 2023 reports that trade is a major income source, close to half of adults earn seasonally or daily, and more than 90% of adults transact in cash. These statistics describe the surveyed population; they do not mean every buyer prefers cash.
- UBOS 2023/24 household statistics report food, drinks and tobacco as approximately 44.8% of household expenditure nationally, with a much higher share in rural than urban households. The exact category includes tobacco and should not be treated as a pure grocery statistic.
- UNDP's Kampala informal-market initiative with Jumia used market agents and pickers to digitize vendor supply. The accompanying account says the model required catalytic investment in devices, data, digital literacy, agents and operational support. The lesson is to bridge access gaps using existing local people and institutions—not assume that every trader will independently maintain a sophisticated digital catalogue.
- Jumia's 2025 annual filing describes failed cash-on-delivery attempts and higher fulfilment cost for rural/secondary destinations, home delivery and bulky items. The lesson is to price and validate fulfilment rather than promise cheap delivery everywhere.

Research:
- [Bank of Uganda / FinScope Uganda 2023](https://bou.or.ug/uploads/Fin_Scope_Uganda_2023_c5593d69fd.pdf)
- [UBOS Annual Statistical Abstract 2024, including UNHS 2023/24 tables](https://www.ubos.org/wp-content/uploads/publications/The-Annual-Statistical-Abstract-2024.pdf)
- [UNDP: bringing Uganda's markets online with Jumia](https://www.undp.org/digital-innovation/news/undp-teams-e-commerce-giant-jumia-bring-ugandas-markets-online)
- [Jumia 2025 annual filing](https://www.sec.gov/Archives/edgar/data/1756708/000175670826000015/jmia-20251231.htm)

### Translate evidence into product constraints

| Operating reality | Engineering/product response |
|---|---|
| Cash remains important | Payment choice must not assume card or wallet use. For coordinated orders, each method needs an explicit confirmation and reconciliation state. |
| Income can be seasonal or daily | Do not infer affordability from demographic data. Offer transparent price, quantity and pack-size comparisons; let buyers state a budget or quantity when useful. |
| Informal merchants have limited time and devices | One-tap availability updates, QR identity, Telegram/assisted workflows and low-bandwidth seller tools. Avoid mandatory ERP inventory. |
| Address systems and landmarks vary | Support country, district/county, subcounty/town/trading centre, area/landmark and optional coarse coordinates. Never require precise GPS for basic discovery. |
| Delivery cost can dominate cheap goods | Separate product price from collection/delivery cost; show an all-in quote or say it is not yet known. |
| Product language varies | Maintain canonical category and attribute IDs with merchant/buyer aliases; validate Luganda, Swahili and other aliases with local speakers and actual query logs. |
| Stock data can be stale | Represent confidence and last confirmation; do not falsely label seller-reported availability as verified stock. |
| Market agents and existing shops already provide trust and access | Allow assisted onboarding or collection partnerships only after partner accountability and unit economics are demonstrated. |

---

## 3. User and shopping context model

LCI should respond to a **shopping context**, not construct a speculative financial or demographic profile.

A context may include:

- Surface: home, hero, search, category, shop, related products, offers.
- Intent: exact search, explore, restock, compare, gift, business purchase, find an offer.
- Category and product attributes.
- User-stated budget, quantity or price range if provided.
- Chosen market scope: nearby, named town/district, all Uganda or supported regional market.
- Preferred fulfilment: pickup, seller delivery, independent courier, scheduled collection or any available option.
- Buyer-owned signals: saved products, saved searches, category interests, followed shops, enquiries and buyer-confirmed purchases.
- Language and alias vocabulary selected or observed from the current search; do not infer sensitive traits.
- Time sensitivity where the buyer explicitly requests it.

### Location has two separate meanings

**Discovery scope** answers: “Where do I want to discover sellers?”  
**Serviceability** answers: “Can this merchant supply this buyer using a real fulfilment method?”

A buyer in Kampala searching for a named Kamuli shop must be able to see it. The platform may then state that local pickup is in Kamuli, inter-town delivery is subject to confirmation, or the seller does not currently serve Kampala.

Do not hide a shop from national search because it is far away. Do not promise delivery because two points have coordinates.

### Context precedence

1. Explicit query or buyer instruction.
2. Explicit buyer-selected location, budget, quantity and fulfilment preference.
3. Product/category requirements.
4. Account-owned preference signals.
5. General marketplace context.
6. Exploration among eligible candidates.

Explicit intent must override generic personalization. A buyer typing a specific shop or model should not be diverted to unrelated personalized inventory.

---

## 4. Canonical catalogue and African product matrix

### 4.1 Keep distinct product concepts distinct

- **Public Listing:** what a buyer can discover from a shop; includes an offer/request state and public selling facts.
- **Operational BusinessProduct:** a merchant's internal trade/inventory record, with optional link to a Listing.
- **ShowroomItem:** an item the shop can showcase as available on order or sample-only; not automatically in stock.
- **Canonical product concept:** an optional normalized identity used to understand that multiple listings across shops refer to the same make/model/size/standardized item.
- **Product variant:** a specific size, colour, pack, model or configuration.
- **Promotion:** a time-bounded commercial term; not just a struck-through price.
- **Collection:** a merchant-curated set of eligible listings.

Do not force every informal product into a global SKU. A local produce heap, handmade item or second-hand appliance may not have a universal manufacturer identity.

### 4.2 Universal product dimensions

Every public listing should be classifiable across these dimensions where relevant:

| Dimension | Example values |
|---|---|
| Taxonomy | Food → grains → maize flour |
| Product identity | Canonical concept, brand, model, variant |
| Local aliases | Common names, spelling variants, transliterations |
| Sale unit | piece, pair, kilogram, litre, bunch, tray, sack, bundle, heap, custom |
| Quantity | Amount plus unit; minimum purchase |
| Price | Amount, currency, per-unit basis, negotiable/quote status |
| Geography | Country, district, town/trading centre, area/landmark |
| Availability | In stock, available on order, unknown, out of stock |
| Availability evidence | Source and last confirmed timestamp |
| Quality/completeness | Usable photo, description, attributes, condition |
| Lifecycle | New, active, seasonal, stale, sold/fulfilled, expired |
| Commercial context | Promotion, bundle, wholesale/retail distinction |
| Fulfilment | Pickup, seller delivery, courier, scheduled or inter-town |
| Relationships | Same item, substitute, complement, bundle, same collection |

### 4.3 Category-specific attribute groups

Do not use one generic attribute list for all product types.

| Category family | Useful attributes |
|---|---|
| Food and staples | sale unit, net quantity, grade/type, pack size, freshness date where meaningful, storage state |
| Fresh produce | local sale unit, estimated quantity/weight where measured, harvest/market date if known, seller-confirmed availability |
| Clothing and footwear | size system, fit, colour, material, condition, gender-neutral product descriptors where applicable |
| Electronics | manufacturer, model, storage/RAM, compatibility, condition, warranty evidence, accessories included |
| Household goods | dimensions, material, capacity, weight/bulk, assembly or transport requirements |
| Furniture | dimensions, material, condition, custom-made status, delivery handling |
| Agricultural inputs | product identity, declared composition, intended use, pack size, batch/expiry when relevant, regulatory eligibility |
| Second-hand goods | condition grade, defects, actual item photos, included accessories, inspection/collection expectations |

### 4.4 Units and price comparability

Create a versioned unit dictionary with:
- canonical unit ID,
- localized display aliases,
- quantity dimension (mass, volume, count, length, area, time or custom),
- base-unit conversion only when the conversion is valid and known,
- whether the unit is standardized or merchant-defined.

Do not convert a “heap” to kilograms without a measured quantity. Do not compare a 500 ml bottle with a 1 litre bottle using raw prices. Do not treat a sack or basket as standardized unless its size is known.

Price comparison rules:
1. Compare the same canonical product and compatible condition/variant first.
2. Normalize to a common unit only when the units and quantities are reliable.
3. Show pack size and unit price together.
4. Where normalization is impossible, show “not directly comparable”.
5. Use total landed cost only when fulfilment charges are grounded.
6. Never silently convert currency or hide a fee.

### 4.5 Taxonomy and aliases

Start with a maintained, versioned taxonomy file and validators, then move to database-managed taxonomy only when merchant contribution and translation workflows require it.

A taxonomy node needs:
- stable ID,
- parent ID,
- canonical label,
- localized aliases,
- category family,
- required/optional attribute definitions,
- allowed unit dimensions,
- allowed product types,
- search synonyms and misspelling rules,
- lifecycle/version.

Aliases can include English, Luganda, Swahili, commonly used market terms and code-switching variants. Native review is required. Search-term aggregate evidence can suggest new aliases, but must not automatically publish an unreviewed translation.

---

## 5. Availability and listing confidence

Availability is a fact with a source and age; it is not just a label.

### Current states to preserve

- UNKNOWN
- IN_STOCK
- AVAILABLE_ON_ORDER
- OUT_OF_STOCK

### Evidence provenance (proposed logical contract)

- TRACKED_STOCK: linked BusinessProduct with trackInventory enabled and a recent stock movement or reconciliation.
- SELLER_CONFIRMED: seller explicitly updated Listing availability.
- MERCHANT_REPORTED: seller says available, but no supporting stock record.
- ON_ORDER: supplier/merchant says it can be sourced after order; lead time must be stated or marked unknown.
- UNKNOWN: no adequate current evidence.
- OUT_OF_STOCK: confirmed unavailable.

Do not create a new inventory source of truth. Derive evidence from current stock records and listing updates only after verifying their relationship.

### Confidence decay

Let:
- q_source be the reliability factor for the evidence source,
- age_hours be the time since last confirmation,
- tau_category be the freshness time constant for that category.

Availability confidence:

[
A(p)=q_{source}cdot e^{-age_hours/	au_{category}}
]

This is an operational confidence estimate, not a claim that the probability is scientifically calibrated. It should be calibrated against observed seller confirmation and failed availability outcomes.

Initial source priors are hypotheses:
- tracked stock with recent movement/reconciliation: q = 0.95,
- seller-confirmed stock: q = 0.80,
- unverified merchant-reported stock: q = 0.60,
- unknown: q = 0.20,
- out of stock: hard ineligible for “available now”.

Illustrative tau values:
- fresh/perishable produce: 6–12 hours,
- frequently changing fast-moving goods: 24 hours,
- general non-perishables: 72 hours,
- durable/long-lived products: 7 days.

These values must be tuned by category and seller update behaviour. If the seller has not confirmed availability, say “availability not confirmed” rather than render a green/verified in-stock badge.

For available-on-order products, store or display:
- estimated sourcing lead time,
- whether the merchant has confirmed supplier access,
- quote expiry,
- cancellation terms where supported.

### Stale availability policy

- High-intent or urgent search: require stronger recent evidence or explicitly label uncertainty.
- General browsing: allow unknown availability only in a clearly labelled discovery area if it is still useful.
- Offers: require valid dates and sufficiently fresh availability.
- Checkout/order acceptance: revalidate availability with the seller or authoritative inventory record before commitment.
- Out of stock: suppress from available-now shelves, but optionally keep a product page accessible with clear status and alternatives.

---

## 6. Location, serviceability and fulfilment feasibility

A distance estimate is not a delivery quote.

### Location hierarchy

Use structured location facts where known:
- country,
- administrative region,
- district,
- subcounty/division,
- town/trading centre,
- village/area/landmark,
- optional coarse shop coordinates,
- service-area coverage declared and confirmed by merchant/partner.

Keep buyer location request-scoped or explicitly selected. Do not retain precise GPS as a personalization profile. Existing seller coordinates are coarse; do not claim route distance from rounded coordinates.

### Fulfilment modes

1. SHOP_PICKUP: buyer collects at shop.
2. SELLER_DELIVERY: seller serves a stated area.
3. INDEPENDENT_COURIER: a courier partner accepts a job.
4. SCHEDULED_CONSOLIDATED: deliveries are grouped by route/time window.
5. INTERTOWN_PARTNER: a transport partner carries a parcel between service points.
6. UNAVAILABLE_OR_UNQUOTED: no confirmed option.

Each offer of fulfilment should include:
- mode,
- service area,
- estimated or quoted fee,
- who supplied the quote,
- quote confidence,
- estimated time/window,
- expiry time,
- last confirmed time,
- responsibility/custody handoff,
- failure/cancellation conditions.

### Fulfilment score

When buyer has selected a mode, ineligible modes are excluded. Otherwise, score only modes that the merchant or partner has declared and that Mudaala can reasonably validate.

A candidate fulfilment score may be:

[
F(p,u)=0.35Z+0.25C+0.20T+0.10K+0.10R
]

Where:
- Z = service-zone compatibility,
- C = cost clarity,
- T = timing/availability fit,
- K = item handling suitability,
- R = reliability evidence.

No variable should be inferred solely from straight-line distance. Missing quote data means cost uncertainty, not a low made-up fee.

### Total landed cost

[
LandedCost = ItemSubtotal + DeliveryFee + ExplicitServiceFees + Taxes
]

Show each component, its source and whether it is quoted or estimated. If delivery is unknown, show product subtotal and state that delivery is not yet priced.

For comparable unit price:

[
UnitLandedCost = LandedCost / ComparableQuantity
]

Only calculate when quantity is measured and units are compatible.

### Failed delivery prevention

Before dispatch:
- confirm buyer's chosen delivery/pickup method,
- reconfirm contact and landmark/collection point,
- confirm item availability and seller readiness,
- show the delivery charge and fee payer,
- confirm payment method and payment state,
- require explicit buyer acceptance of any material change.

For a cash-on-delivery option, require an additional confirmation/availability check before a courier is sent. Track failed attempt reason codes; don't classify a buyer as unreliable after one ambiguous failure.

---

## 7. Ranking architecture: gates, scores and slate composition

Do not make one opaque score responsible for every decision.

### Stage 0 — hard eligibility

A candidate is excluded from the relevant placement if:
- listing is not active/public or is expired/hidden/seed content,
- shop is moderated/suspended or not publicly eligible,
- listing is a request rather than an offer for a product shelf,
- prohibited or unsafe product policy applies,
- price is invalid for the intended surface,
- confirmed out-of-stock when surface promises available-now,
- product/merchant relation is inconsistent,
- required service mode is impossible,
- offer has expired or terms are invalid,
- unresolved severe integrity restriction applies.

A merchant's popularity, sale history, paid budget or fairness deficit can never bypass this gate.

### Stage 1 — candidate retrieval

Build candidate pools using existing database and search access paths:
- exact title/brand/model/query match,
- taxonomy/category match,
- localized alias/synonym match,
- buyer saved items and saved searches,
- followed shops,
- relevant past enquiries and confirmed purchases,
- shop and area scope,
- active eligible offers,
- complementary/substitute relationships,
- fresh eligible catalog candidates.

Use multiple retrieval channels, deduplicate by listing and canonical product where known, then enforce a strict candidate limit. Avoid scanning or scoring the entire catalogue per request.

### Stage 2 — feature calculation

Each feature must be independently testable and have provenance:
- I: intent/query/category fit.
- P: buyer preference fit.
- A: availability confidence.
- F: fulfilment suitability.
- V: buyer value, including comparable unit and landed-cost clarity.
- Q: product information quality.
- M: merchant operational evidence.
- X: freshness.
- N: novelty.
- O: offer quality, only on offer surfaces.
- U: merchant opportunity deficit, used by slate allocation rather than as a hidden trust score.

Normalize scores to [0,1]. Unknown values must be represented as unknown with confidence; don't silently substitute a favourable default.

### Stage 3 — surface-specific score

Proposed initial weights, to be treated as experiment configuration rather than immutable constants:

**Homepage general discovery**

[
S_{home}=0.28I+0.10P+0.15A+0.15F+0.12V+0.08Q+0.06M+0.03X+0.03N
]

**Hero candidate**

[
S_{hero}=0.28I+0.15A+0.16F+0.15V+0.10Q+0.07M+0.05X+0.04N
]

**Search**

[
S_{search}=0.48I_{query}+0.12A+0.12Q_{attribute}+0.10V+0.08F+0.06M+0.04X
]

For exact model/brand queries, exact match should be a lexicographic gate or dominant feature rather than allow a popular but wrong product to win.

**Category browsing**

[
S_{category}=0.24I+0.14P+0.15A+0.13F+0.12V+0.08Q+0.06M+0.04X+0.04N
]

**Shop product shelf**

[
S_{shop}=0.20I+0.18A+0.15V+0.15Q+0.12M+0.10X+0.10N
]

The merchant's curated ordering is a distinct editorial layer and is not silently overwritten by this score.

**Offer ranking**

[
S_{offer}=0.25G+0.20I+0.15A+0.15V+0.10F+0.10T+0.05X
]

Where G = verified savings or bundle value and T = reference-price/terms confidence.

These are initial priors for offline benchmarking. Do not claim they are optimal or calibrated until evaluated with Mudaala data. Keep separate coefficients by category family when evidence shows meaningful differences.

### Stage 4 — slate composition

The page is a set, not simply a sorted list.

Select a slate that maximizes relevance while limiting repetition and excessive merchant/category concentration:

[
SlateUtility = sum_{p}x_pS_p - lambda_1 Redundancy - lambda_2 Concentration
]

Subject to:
- only eligible products,
- no duplicate listing,
- no duplicate canonical product from the same merchant when a useful alternative exists,
- merchant caps in broad discovery,
- category diversity where supply supports it,
- no cross-surface suppression for explicit exact search,
- a bounded number of exploration placements,
- user's chosen category/location/price filters always respected.

Starting constraints for general browse:
- top 4: at most 1 product per shop where at least 4 eligible shops exist;
- top 12: at most 2 products per shop where supply permits;
- no fixed category quota where it would create irrelevant results;
- allow repeated seller results when the buyer explicitly searches a named shop or exact product and the inventory genuinely belongs together.

Revisit these caps with actual merchant density, especially in narrow rural categories.

### Stage 5 — truthful explanations

Return reason codes, not private raw features:
- matches your search,
- matches a category you selected,
- from a shop you follow,
- recently updated,
- seller-confirmed availability,
- available for pickup/delivery in selected area,
- genuine offer based on verified price evidence,
- new discovery from an eligible shop.

Never tell buyers that a product is “popular”, “best-selling”, “verified”, “nearby” or “discounted” without the corresponding evidence.

---

## 8. Merchant fairness and exploration

### Fairness is opportunity correction, not equal outcomes

The platform should not guarantee identical impressions to every shop. A specialist shop with one relevant item and a general shop with a large, high-quality catalogue have different eligible supply.

But a large catalogue must not win simply by generating more candidate rows, and historical exposure must not reinforce itself indefinitely.

### Measure exposure correctly

Position-weighted exposure:

[
E_s = sum_{p in s}sum_{i} impressions_{p,i}cdot w_i
]

Position weights should be estimated from Mudaala's own display and interaction data, not copied blindly from another platform. Before enough data exists, use coarse position buckets already supported by ListingExposureDaily.

Potential shop opportunity demand:

[
Q_s = sum_{p in eligible(s)} max(0, Relevance_p-r_{min})cdot Demand_{category(p),area}
]

Apply a diminishing-return function so 100 products do not automatically create 100 times the target exposure:

[
Target_s = rac{sqrt{Q_s}}{sum_jsqrt{Q_j}}
]

This is an initial fairness hypothesis. It should be compared against alternatives such as capped linear supply, per-category eligible supply and service-zone-adjusted demand.

Exposure deficit:

[
D_s = max(0, TargetExposure_s - ActualExposure_s)
]

Use D_s to choose among candidates that are already sufficiently relevant. Do not add a large numerical boost that could overwhelm relevance.

### Controlled exploration

- Explore only among eligible products.
- Require a minimum relevance threshold.
- Reserve a small share of broad-discovery placements for candidates with low evidence but high-quality, current listings.
- Do not explore in safety-sensitive, exact-match or urgent fulfilment contexts if confidence is inadequate.
- Newness alone is not quality. A new shop receives an opportunity to be evaluated, not an automatic ranking premium.
- Use stable, documented exploration cohorts; never randomize a buyer's page without a measurement plan.

Initial experiment: test 1 of every 10 broad-discovery positions as an exploration-eligible slot when the candidate pool is sufficiently relevant. This is a test allocation, not a permanent quota. Hero exploration should be even more conservative and should only occur when the candidate is close to the best eligible hero score.

### Fairness dashboard

Measure by category, district/town and merchant tenure:
- share of eligible exposure received,
- exposure per eligible relevant listing,
- unique shops exposed,
- share of shops receiving zero exposure,
- top-1%, top-10% and top-20% exposure concentration,
- HHI and Gini of shop exposure,
- qualified connections per 1,000 eligible exposures,
- seller response and actual outcome after exposure.

A fairness intervention is not successful if it increases low-value impressions without qualified connections. It is also not fair if all rural shops are compared to urban shops in one national pool without accounting for demand and serviceability differences.

---

## 9. Cross-surface merchandising policy

### Marketplace home

1. One calculated hero product, stable through the current browsing session.
2. Compact shop discovery; products remain visually primary.
3. Household essentials or other category shelves only where relevant supply exists.
4. Offers with validated terms and clear net value.
5. Fresh discoveries, including eligible underexposed sellers.
6. Product category navigation.
7. Broader marketplace discovery.

Do not hard-code the same product into multiple top-of-page modules. Use a request-local exposure exclusion set to avoid repetition.

### Hero selection policy

- Recompute on a new home session or controlled refresh window, not on every component rerender.
- Keep the selected product stable during a session.
- Suppress recent hero repeats where the eligible pool is large enough.
- Replace immediately when status, price, moderation or availability becomes ineligible.
- Do not use unsupported urgency or fake countdowns.
- Show seller, price, unit, availability and fulfilment uncertainty clearly.
- If no strong personalized candidate exists, use a strong general candidate.
- If the candidate pool is weak, show category navigation rather than force a low-quality hero.

Initial hero cooling-off hypothesis: 12–24 hours for the same buyer/device context, with a fallback when catalog supply is small. This value is not a permanent product rule; measure fatigue and exposure concentration.

### Shop storefront

Keep the shop's identity, address/landmark and contact information clear. Product cards remain more prominent than shop-navigation decoration.

Recommended order:
1. Shop identity and useful service/location information.
2. Merchant-selected spotlight or featured collection.
3. Current valid shop offers.
4. New arrivals with current or clearly qualified availability.
5. Shop collections (reuse ProductCollection).
6. Category navigation/facets where the catalogue warrants them.
7. Available-now items.
8. Full catalogue.

Merchant-selected content must pass normal eligibility. An in-stock claim requires appropriate evidence. A merchant cannot promote an expired, hidden, prohibited or false-price listing.

### Shop product ordering

Within a merchant's own catalogue:
- respect a merchant-selected collection order for that named collection;
- provide a platform-generated available-now shelf;
- show genuine new arrivals;
- show active offers;
- then provide all products with useful sorting by category, price and freshness.
Do not use the merchant's own inventory as buyer-personalized recommendation content for that same merchant owner.

### Search

Search is not an ad feed. Explicit query relevance dominates personalization and organic merchandising. Return exact matches, close matches and alternatives in clearly distinguishable groups. If no result exists, show corrected queries, category alternatives or nearby/national scope controls rather than silently returning unrelated popular products.

### Product detail

Use product relationships:
- same product / same model,
- suitable alternative,
- lower-cost alternative,
- complementary product,
- same-shop related products.
Do not label a substitute as an exact match. Keep own-shop items excluded where appropriate. Cross-shop comparisons must disclose variant, condition, quantity and fulfilment differences.

### Cross-surface deduplication

Use a short-lived in-request set to avoid repeating a product on one page. Use daily aggregate exposure to moderate repeated placements across visits; do not store a raw person-level browsing ledger. Intentional search must override generic fatigue suppression.

---

## 10. Shop merchandising and product collections

Use current ProductCollection and ProductCollectionItem for initial shop-curated collections. Do not add another collection table without a demonstrated gap.

Suggested collection templates:
- Featured in this shop
- New arrivals
- Everyday essentials
- Offers
- Kitchen / home / clothing / other shop-specific categories
- Seasonal selection
- Customer favourites only where actual evidence supports the label

Collections may have start/end dates and sort order, but every item is revalidated at read time for public visibility, shop ownership and product eligibility.

A merchant can nominate a small number of spotlight items. Start with one primary featured product and a small curated collection rather than unlimited manual override across the whole shop.

Shop-level ranking is separate from product-level ranking:
- buyer/shop category fit,
- relevant product availability,
- location/service-area compatibility,
- catalogue usefulness,
- operational evidence,
- freshness and completeness,
- customer outcomes when confirmed.

A strong shop score does not make every one of its products eligible. A weakly evidenced new shop is not automatically untrustworthy.

---

## 11. Offers and promotion integrity

### Offer types

- PRICE_REDUCTION
- BUNDLE
- MULTI_BUY
- VOLUME_PRICE
- INTRODUCTORY_PRICE
- SEASONAL
- CLEARANCE
- DELIVERY_PROMOTION

Do not make all offer types look like a percentage-off discount.

### Offer data contract

A promotion should eventually define:
- listing/product and merchant,
- offer type,
- start/end time and timezone,
- eligible quantity/variant,
- current price or bundle price,
- prior/reference price and its evidence source,
- price-history window,
- availability constraints,
- redemption/usage limit if applicable,
- delivery/pickup applicability,
- terms and exclusions,
- creator and last editor,
- moderation/status,
- audit history.

### Reference-price integrity

Listing.compareAtPrice alone is a seller-provided claim; it is not proof of a genuine previous selling price.

Use PriceSnapshot only after auditing what creates snapshots and whether it is comprehensive. Otherwise start recording dated snapshots prospectively.

Show “Was X, now Y” or a percentage reduction only when there is evidence for the reference price under the applicable policy. If the evidence is incomplete, show a current price or “bundle price” without an unsubstantiated saving claim.

Bundle value can be computed against the sum of the individual current prices only when every component is simultaneously available at those prices:

[
BundleSavings = sum_i CurrentIndividualPrice_i - BundlePrice
]

Net buyer saving should subtract any incremental delivery/service cost caused by the bundle.

### Promotion ranking

Rank on:
- verified net savings,
- buyer relevance,
- availability confidence,
- price/quantity comparability,
- serviceability and delivered cost,
- terms clarity,
- expiry and timing.

A small genuine discount on a desired, available item can outrank a large unverified discount. Do not reward fake urgency, inflated reference prices or repeated resetting of promotion dates.

### Sponsored placements

AdCampaign/AdCreative remain a separate paid system. Organic and sponsored slots must be distinct, labelled and reported separately. Ads are subject to the same product safety and truthful-price eligibility gates. Payment cannot affect seller trust or organic recommendation rank.

---

## 12. Household baskets and shopping missions

Household-oriented discovery should be a buyer-controlled mission, not a demographic profile.

Possible missions:
- restock essentials,
- compare prices,
- buy a specific item,
- shop nearby,
- source an item from another town,
- find a bundle or offer,
- business restock.

### Basket assistance

A future basket assistant can help compare a user-selected list across shops. It must account for:
- item price and comparable units,
- availability confidence,
- minimum quantities,
- multiple merchants,
- delivery or collection fees,
- basket splitting,
- freshness/handling,
- user-preferred fulfilment,
- whether items can realistically be delivered together.

Do not assume buying everything from one merchant is always cheapest. Conversely, do not recommend splitting a low-cost basket across four shops if the extra delivery cost defeats the savings.

For candidate basket plan b:

[
BasketCost(b)=sum_i itemCost_i + sum_{s in shops(b)} fulfilmentCost_s + explicitFees
]

Compare against a buyer-stated objective such as lowest total cost, fewest shops, fastest collection or preferred merchants. Do not infer a household's disposable income or vulnerability.

A multi-shop basket, consolidation or shared delivery is a later-stage capability. Do not show “one delivery” unless a real operator can consolidate the items and accept the responsibility.

---

## 13. Merchant and product evidence are separate

Maintain separate conceptual dimensions:

1. Identity/legitimacy evidence.
2. Product information and availability quality.
3. Responsiveness to actual, intentional enquiries.
4. Confirmed transaction evidence.
5. Fulfilment/customer outcomes when observed.
6. Policy integrity and substantiated violations.
7. Audience/interest, such as follows.
8. Product relevance to a particular buyer.

Do not combine follows, sales, service quality and trust into one opaque merchant score.

### Confidence-aware outcome estimates

For an observed outcome rate with x positive outcomes out of n eligible opportunities, use a smoothed estimate:

[
hat p = rac{x+alpha}{n+alpha+eta}
]

But only if the denominator is defined correctly. A merchant should not be penalized for an impression they never had a fair chance to receive. Estimate outcomes by relevant category and exposure position where possible.

Unknown is not zero. Do not classify missing delivery confirmation as a failed delivery. Do not treat a seller-entered sale as a platform-processed payment.

---

## 14. Unit economics as an operational guardrail

LCI can recommend useful products, but the business must understand the cost of completing a transaction.

For an order or service journey:

[
CM = CommissionRevenue + NetServiceRevenue - PaymentCost - CourierCost - VariableSupportCost - ExpectedFailureCost - ExpectedReturnCost
]

For a discovery-only or contact-first journey, measure cost per qualified connection instead of pretending that every contact becomes revenue.

Estimate expected fulfilment cost:

[
ExpectedFulfilmentCost = P(success)cdot Cost(success) + P(failure)cdot Cost(failure)
]

Keep probabilities and costs grounded in actual partner quotes and Mudaala outcomes. Do not fabricate a national delivery-price model from straight-line distance.

Segment economics by:
- category,
- item size/weight,
- district and service zone,
- delivery mode,
- payment method,
- basket size,
- merchant,
- successful versus failed journey.

Never subsidize delivery universally as a growth tactic without a contribution-margin experiment and a budget cap.

A product can be valuable to the buyer but not economical for door delivery. Show pickup or scheduled delivery rather than suppressing the product entirely.

---

## 15. Technical architecture within the existing stack

Keep LCI modular inside the existing Next.js App Router / TypeScript / Cloudflare Worker application. PostgreSQL remains the source of truth. Prisma remains the default application access layer. Do not introduce a recommendation microservice, new cache authority or ML platform for the first release.

### Logical module boundaries

Suggested structure, subject to repo conventions:

- commerce-intelligence/context
- commerce-intelligence/catalog
- commerce-intelligence/taxonomy
- commerce-intelligence/eligibility
- commerce-intelligence/features/availability
- commerce-intelligence/features/value
- commerce-intelligence/features/fulfilment
- commerce-intelligence/features/merchant-evidence
- commerce-intelligence/features/buyer-relevance
- commerce-intelligence/ranking/home
- commerce-intelligence/ranking/hero
- commerce-intelligence/ranking/search
- commerce-intelligence/ranking/category
- commerce-intelligence/ranking/shop
- commerce-intelligence/ranking/offers
- commerce-intelligence/slate-composition
- commerce-intelligence/reasons
- commerce-intelligence/policy-config
- commerce-intelligence/evaluation

Keep pure scoring and slate composition free from database calls. Candidate retrieval and serialization are separate. Ranking input/output should have schema validation and a policy version.

### Initial route strategy

Reuse existing /api/recommendations and search/Browse flows where practical. Add narrow endpoints only for capabilities that need them, such as:
- home merchandising slate,
- shop storefront collections/merchandising,
- offers feed,
- recommendation impression recording,
- merchant availability confirmation.

Do not create an endpoint for every shelf. A single bounded surface API or a small number of domain endpoints is preferable.

All private recommendation responses must retain the current private/no-store behavior. Public anonymous general discovery may be cached only with safe cache keys and no personalized content. Never place private buyer preferences in a shared cache.

### Candidate retrieval performance

- Use existing indexes for status/category/taxonomy/county and shop ownership where available.
- Add indexes only after query-plan review and realistic workload measurement.
- Use bounded candidate retrieval and a maximum page size.
- Avoid N+1 queries; batch related merchant, collection, stock and price evidence.
- Compute simple deterministic features in TypeScript.
- Cache derived, non-authoritative candidate pools where safe; price/availability changes must invalidate or expire affected entries.
- PostgreSQL remains truth for ownership, stock, price and moderation.
- Worker CPU, DB queries, response bytes and cache hit rate are release metrics.

---

## 16. Data and migration plan

Do not create a large set of new tables at once. The first implementation should reuse existing models and add only missing, justified information.

### Stage A — use existing records

- Listing taxonomyId, attributes, unit, quantity, availabilityStatus and availabilityUpdatedAt.
- BusinessProduct tracked stock only through an audited explicit mapping.
- ProductCollection for shop curation.
- PriceSnapshot after source audit.
- CategoryInterest, SavedProduct, SavedSearch, ShopFollow and buyer-confirmed transaction evidence.
- ListingExposureDaily for aggregate product exposure.
- Existing order/event models only where actual service workflows are confirmed.

### Stage B — likely additions after data audit

Possible additive entities (names are conceptual; inspect existing schema first):

1. TaxonomyAlias: taxonomy node, locale, alias, normalization form, source and review state.
2. UnitDefinition: canonical unit, dimension, localized label and conversion metadata.
3. ListingAvailabilityEvidence: listing, source type, status, observed/confirmed time and actor class; only if current fields cannot preserve provenance adequately.
4. Promotion: normalized offer terms, period, status, eligible products/variants and merchant owner.
5. PriceObservation: product/listing, price, currency, unit, observed date, source and evidence confidence; or reuse PriceSnapshot if its current semantics are sufficient.
6. MerchantServiceArea: merchant, geography/service zone, fulfilment mode, confirmation time and active state.
7. FulfilmentQuote: quote source, method, origin/destination zones, fee, estimate, expiry and confidence. Do not treat a calculation as a courier commitment.
8. RecommendationPolicyVersion / experiment assignment: only where existing feature/config infrastructure does not already solve versioned policy.
9. Aggregate shop exposure projection: derived from current listing exposure, not a raw buyer ledger.
10. Commerce event outbox: only after confirming there is no reliable existing event dispatch mechanism; event payloads must be minimized and deduplicated.

Before new tables:
- compare schema.prisma with live PostgreSQL catalog and applied migrations,
- inspect grants and RLS for the restricted runtime role,
- inspect all route/service read and write paths,
- define owner, retention, delete/correction behavior,
- design indexes from actual query plans,
- write migration and rollback/backfill plan,
- use Decimal/minor units for money (UGX whole-shilling policy where appropriate; foreign currency precision is currency-specific),
- test with production-like data in disposable PostgreSQL.

---

## 17. Event contracts and privacy

### Existing telemetry to preserve

Current ListingExposureDaily stores daily counts by listing, Uganda calendar day, surface and coarse position. It does not retain viewer identity, IP, phone number or raw event stream. Keep this minimization.

### Event types and meaning

| Event | Meaning | Does not prove |
|---|---|---|
| IMPRESSION | Listing rendered in a visible, measured placement | Unique person, interest or attention |
| OPEN | Buyer deliberately opened detail | Purchase |
| SAVE | Buyer saved item | Purchase intent certainty |
| ENQUIRY_CREATED | Buyer intentionally contacted a merchant | Seller accepted or sale occurred |
| MERCHANT_RESPONDED | Seller sent a substantive response | Fulfilment |
| SALE_REPORTED | Merchant recorded a sale | Buyer confirmation or payment settlement |
| SALE_BUYER_CONFIRMED | Buyer confirmed the sale through the supported mechanism | Payment by Mudaala |
| ORDER_ACCEPTED | Seller accepted a structured order | Payment or dispatch |
| PAYMENT_CONFIRMED | Payment provider or approved evidence flow confirmed payment | Successful delivery |
| DISPATCHED | Courier/seller marked order dispatched | Buyer received it |
| DELIVERED | Delivery evidence exists under the defined protocol | Buyer satisfaction unless separately confirmed |
| COMPLETED | The commerce workflow's explicit completion condition is satisfied | Repeat purchase |
| CANCELLED / RETURNED / DISPUTED | A negative or reversed outcome with reason and provenance | Fraud unless adjudicated |

Only trusted server-side workflow transitions can write authoritative purchase, payment, fulfilment, trust or integrity evidence. Public clients cannot submit a “sale completed” event.

### Minimal telemetry rules

- Keep exposure aggregated by listing/surface/position/day.
- Shop metrics can be derived from listing ownership and approved aggregation queries.
- Account-owned preference records remain private to that buyer.
- Do not retain raw browse paths merely to make recommendation evaluation easier.
- Use deduplication/idempotency for retries.
- Separate explicit user actions from inferred signals.
- Record event source and evidence class.
- Correct or reverse events without erasing audit history.
- Define retention and deletion behavior before collecting any new event stream.
- Do not contact users or merchants through push, SMS, Telegram or WhatsApp merely because a recommendation was shown.

### Source confidence hierarchy

1. Server-authoritative state transition backed by the defined workflow.
2. Independent payment/courier provider webhook with signature and deduplication.
3. Buyer confirmation through a verified capability.
4. Merchant-entered transaction record.
5. Intentional enquiry or response.
6. Passive click/open/impression.

This hierarchy is purpose-specific. A provider webhook may confirm a payment but does not prove item quality; buyer confirmation may confirm receipt but not bank settlement.

---

## 18. Measurement and offline evaluation

### North-star metrics

**Buyer:** proportion of discovery journeys that end in a useful, informed buyer action and—where observable—a successful transaction or fulfilment.

**Merchant:** qualified connections and evidenced commerce outcomes per eligible opportunity, segmented by category, locality and shop tenure.

**Marketplace:** contribution margin per successfully completed order or cost per qualified connection, with reliability and fairness guardrails.

### Required metric definitions

| Metric | Definition |
|---|---|
| Relevant discovery rate | Human-judged relevant products in top K / all judged top-K products |
| Search success@K | Query sessions with a useful result selected within top K / eligible query sessions |
| Availability accuracy | Sampled displayed availability claims confirmed correct / sampled claims |
| Price accuracy | Sampled displayed prices confirmed correct / sampled prices |
| Qualified enquiry rate | intentional enquiries / eligible detail opportunities |
| Seller response rate | substantive seller responses / eligible enquiries |
| Buyer-confirmed sale rate | buyer-confirmed sales / eligible enquiries or orders; report denominator explicitly |
| Fulfilment success rate | completed/delivered outcomes / accepted dispatches, with cancellation states separately reported |
| All-in price accuracy | quoted landed costs within the declared tolerance of actual buyer cost / sampled completed orders |
| Shop exposure concentration | HHI/Gini and top-percentile share over eligible exposure |
| New-shop opportunity | share of relevant category/locality discovery received by new eligible shops |
| Contribution margin | revenue attributable to journey minus variable cost under a documented accounting definition |

Always report numerator, denominator, observation window and confidence. Segment by geography, category, fulfilment mode and source confidence.

### Offline evaluation before online change

Create a versioned Ugandan evaluation set containing:
- exact product and shop queries,
- common misspellings,
- local-language and code-switched terms validated by speakers,
- alternative units and pack sizes,
- budget/price comparisons,
- nearby and named-town searches,
- low-supply rural queries,
- new-shop cold-start examples,
- unavailable/stale listings,
- second-hand product conditions,
- genuine and fake discount examples.

Human reviewers should label:
- exact match,
- acceptable substitute,
- complementary product,
- irrelevant,
- unsafe/ineligible,
- availability uncertainty,
- price comparability,
- serviceability.

Track Precision@5, NDCG@5, Search Success@5, category/merchant diversity and no-result quality. The benchmark must not use synthetic relevance labels as evidence of real-world business improvement.

### Online experiments

Use gradual feature flags:
1. baseline existing ordering,
2. new eligibility/feature scoring,
3. slate composition/fairness,
4. hero rotation,
5. offers ranking,
6. shop collections.

Do not change all dimensions simultaneously.

Randomize only at an appropriate stable unit and avoid personalized cache leakage. Analyze intent-to-treat and report guardrails. If traffic is too small for a statistically powered A/B test, use a controlled before/after pilot, matched cohorts and qualitative review; do not claim statistical significance.

Stop or roll back if:
- ineligible or unavailable products materially increase,
- price/offer complaints rise,
- response latency or DB load exceeds budget,
- buyer privacy boundary is breached,
- merchant concentration worsens beyond the pre-agreed guardrail,
- conversion improves only by worsening fulfilment/failure economics.

---

## 19. UX and connectivity requirements

- Guest discovery remains first-class.
- Fast text content must render before optional heavy media.
- Lazy-load below-the-fold images and use existing image optimization.
- Do not preload every product image on the homepage.
- Keep the hero stable during a session to avoid layout movement.
- Preserve browse and search when recommendation service fails.
- Use explicit loading/empty states; do not show fake placeholder products as real inventory.
- Avoid requiring GPS, contacts, app installation, digital payments or account creation for ordinary product discovery.
- Keep important actions operable on low-end Android screens and narrow viewports.
- Support keyboard/screen-reader semantics and sufficient contrast.
- Offer clear retry and seller-confirmation paths when the connection is intermittent.
- Keep Telegram/assisted seller channels connected to the same product and shop identity, not parallel catalogues.
- Language aliases must be reviewed; an LLM may suggest mappings for moderation but must not publish unreviewed product identity or safety claims.

---

## 20. Failure modes and safeguards

| Failure | Safeguard |
|---|---|
| Merchant lists an item they cannot supply | Stale availability confidence, seller reconfirmation, suppression from available-now |
| Listing price is old | Last-updated timestamp and seller confirmation before order acceptance |
| Inflated compare-at price | Price observation/history evidence; no verified discount claim from seller assertion alone |
| Incomparable pack sizes | Unit normalization only with valid quantity and unit |
| Cheap item has expensive delivery | Landed-cost disclosure or no delivery comparison until quote |
| Buyer address is ambiguous | Landmark/trading-centre confirmation, pickup option, contact before dispatch |
| Cash-on-delivery fails | Explicit confirmation, reason codes, avoid dispatch without readiness checks |
| New shop has no history | Explore within eligible/relevant pool; don't assign negative trust by default |
| Large shop owns many candidate listings | Merchant caps, canonical deduplication and exposure accounting |
| Fake impressions/clicks | Rate limits, bot filtering, no ranking authority from raw client counts alone |
| Seller manipulates discounts or stock | Evidence provenance, audit trail and human review for material disputes |
| Recommendation service fails | General deterministic fallback; Browse remains available |
| Courier integration fails | Do not claim delivery confirmed; show pickup or re-quote |
| Buyer data leaks via cache | Private/no-store for account-derived responses; tenant-safe tests |
| Paid campaign affects organic ranking | Separate pipeline, clear labels, audit and separate metrics |

---

## 21. Phased implementation plan and release gates

### Phase 0 — reconcile facts and audit data (no user-visible change)

Work:
- Confirm the intended target commerce contract: coordinated order lifecycle is the strategic direction, while the present live experience and repository documents still describe a discovery/contact-first contract.
- Map all actual routes and services for CommerceOrder, payment state, delivery method, cancellation, returns and event transitions.
- Audit Listing-to-BusinessProduct mapping coverage and stock freshness.
- Audit PriceSnapshot semantics and write coverage.
- Profile listing completeness, taxonomy coverage, alias gaps, prices, availability age and merchant distribution.
- Verify the live DB schema, grants, RLS and migration history against the repository.
- Capture Browse/search latency, DB calls, current exposure and enquiry/sale baselines.

Exit:
- One agreed current-versus-target capability matrix.
- Data quality report with no personal buyer data exposed.
- Baseline query plans and performance.
- No migration or production behavior change.

### Phase 1 — local data and truthful availability

Work:
- Define canonical category/unit dictionaries and local alias review process.
- Standardize attribute validation for the highest-volume category families.
- Add availability evidence provenance only if existing fields are insufficient.
- Connect tracked stock to public listing availability only through explicit, tested mapping.
- Add user-facing last-updated/availability wording and seller reconfirmation path.

Exit:
- Unknown is not rendered as in stock.
- A stock update affects only the linked listing and correct variant.
- No legacy listing is silently linked to the wrong product.
- All existing records remain intact.

### Phase 2 — African-aware home and hero merchandising

Work:
- Extend existing recommendation logic using availability, data confidence, household value and known fulfilment suitability.
- Add surface-aware scoring configuration.
- Add session-stable calculated hero, suppression and graceful fallback.
- Add cross-surface dedup within the page.
- Add merchant slate constraints and exposure measurement.
- Preserve general picks and buyer control.

Exit:
- Hero is stable within a session.
- No invalid product can be selected.
- Explicit queries are not overridden.
- Broad browse gives qualified smaller/new shops an evaluated opportunity.
- Latency and database load remain within measured budgets.
- No personalization data leaks into public caches.

### Phase 3 — shop merchandising and product matrix

Work:
- Reuse ProductCollection for merchant-selected collections.
- Add eligible primary spotlight behavior.
- Add category-aware product attributes and filter facets for priority product families.
- Add new arrivals and available-now shelves only with proper evidence.
- Add product relationships where sufficient structured facts exist.

Exit:
- Merchant-curated products remain owned by that shop.
- Product visibility is revalidated at request time.
- Product ordering respects collection curation and platform eligibility.
- A shop with little catalogue data does not show empty or fabricated sections.

### Phase 4 — verified offers and household value

Work:
- Audit/reuse PriceSnapshot.
- Add reliable price observation or promotion model only where needed.
- Distinguish price reduction, bundle, volume price and seasonal offer.
- Calculate savings only against valid comparables.
- Rank offers by net value and availability.
- Add promotion auditing and correction workflow.

Exit:
- No “verified discount” label from compareAtPrice alone.
- Bundle savings compare the same items/quantities.
- Expired offers disappear.
- No hidden delivery cost in displayed value.

### Phase 5 — fulfilment-aware commerce

Work:
- Reconcile consumer order state model with live routes.
- Complete seller acceptance, stock reservation policy, payment-provider integration, dispatch partner acceptance, proof of delivery, cancellation, return/refund and reconciliation workflows as separately approved workstreams.
- Implement pickup, seller delivery and independent courier only when operationally supported.
- Create service area and quote confidence contracts.
- Track contribution margins and failure reasons.

Exit:
- State transitions are enforced server-side and auditable.
- Payment claims come from approved evidence/provider verification.
- Courier status cannot be client-forged.
- Order total and fees are immutable snapshots once accepted, with controlled adjustment.
- Failure, cancellation, dispute and return are testable end-to-end.
- Per-mode unit economics are known.

### Phase 6 — statistical learning and regional configuration

Work:
- Smoothed confidence estimates.
- Exposure-adjusted outcome evaluation.
- Controlled exploration.
- Contextual bandit only with logged action probabilities and stable policy versioning.
- Learning-to-rank only when the dataset is sufficiently representative, label quality is trustworthy and online evaluation is possible.
- Country-level configuration for currency, providers, tax, locale, units, geography and fulfilment.

Exit:
- Model performance beats deterministic baseline on relevant outcomes and guardrails.
- Results are segmented and reviewed for locality and merchant fairness.
- Rollback to deterministic policy is tested.
- No country assumptions are reused without local validation.

---

## 22. Initial acceptance-test matrix

| Scenario | Expected result |
|---|---|
| Buyer in Kampala searches for a named Kamuli merchant | Show the named merchant even though it is not nearby; clearly disclose location and serviceability. |
| Buyer selects Near me in Kamuli | Prioritize eligible serviceable local candidates, not sellers with stale coordinates. |
| Rural shop has no impression/sales history but a complete relevant product | Eligible for controlled exploration; no automatic trust penalty. |
| Large shop has 50 near-duplicate listings | Deduplicate or cap broad-surface placements so catalogue size alone does not dominate. |
| Seller's stock is unknown | Do not label in stock; may appear in a clearly labelled general discovery context if appropriate. |
| Tracked inventory is linked to a public listing and stock reaches zero | Listing available-now eligibility changes only after the correct transaction/mapping updates. |
| Product uses a “heap” unit without measured weight | Do not compare price/kg. Show merchant's unit and quantity context. |
| Bundle claims 20% saving but individual prices are not supported | Do not display verified percentage savings. |
| Product price is low but delivery quote is unknown | Show product price; state delivery cost needs confirmation. |
| Buyer chooses exact model query | Exact product/variant beats generic popularity. |
| Buyer has no profile | Useful general discovery without forcing sign-in. |
| Buyer chooses general picks | Do not use private personalization for that response. |
| Same item appears in hero and shelf on one page | Suppress duplicate placement unless the surface intentionally explains a different relationship. |
| Product becomes hidden/expired between cache refreshes | Authoritative eligibility check suppresses it at read time. |
| Recommendation system times out | Existing Browse/search general path still works. |
| Merchant nominates an ineligible product as spotlight | Reject/suppress with understandable merchant correction message. |
| Paid creative exists | It appears only in a clearly labelled sponsored slot; organic score is unchanged. |
| Cash order is not reconfirmed before dispatch | Do not create a courier dispatch instruction. |
| Buyer disputes a seller-recorded sale | Preserve disputed state; exclude it from confirmed-sale learning until resolved. |

---

## 23. Implementation tickets (ordered)

### P0 — Read-only audit and contract reconciliation
1. Inventory actual public discovery surfaces and their current queries.
2. Inventory current product, showroom, variant and BusinessProduct links.
3. Audit PriceSnapshot and monetary readers/writers.
4. Inventory CommerceOrder routes, events and missing lifecycle steps.
5. Compare Prisma schema and migrations to live database catalog and permissions.
6. Generate catalogue quality and location/availability freshness report.
7. Create a representative Uganda search/relevance benchmark.

### P1 — Deterministic local-commerce features
8. Add a versioned local taxonomy/unit/alias dictionary for top categories.
9. Implement availability confidence as a pure function.
10. Implement comparable-unit and landed-cost feature functions.
11. Extend candidate eligibility to respect the evidence contract.
12. Add surface-policy configuration with version identifiers.
13. Add slate composition with seller and product deduplication.
14. Add session-stable hero and general-pick fallback.
15. Add exposure and fairness reporting from existing aggregates.

### P2 — Shop and offer merchandising
16. Add merchant spotlight using ProductCollection.
17. Add shop shelf policies for offers, new arrivals and available-now.
18. Audit PriceSnapshot; implement reference-price validation.
19. Add bundle/multi-buy representation where there is real seller demand.
20. Add buyer-facing offer explanations and correction process.

### P3 — Fulfilment-aware commerce
21. Reconcile and complete order state contract.
22. Define service areas and quote provenance.
23. Integrate a single delivery partner or controlled pilot area.
24. Complete payment verification/reconciliation for one approved payment rail.
25. Complete dispatch and delivery proof for the pilot.
26. Add cancellation, return, refund and dispute paths.
27. Introduce per-order contribution margin reporting.

### P4 — Learning and expansion
28. Build controlled experiments and offline ranking evaluation.
29. Add feedback controls and confidence-aware outcome estimates.
30. Introduce exploration with exposure logging and propensities.
31. Evaluate contextual bandits only after sufficient trustworthy evidence.
32. Create country configuration and local partner readiness checklist.

---

## 24. Decisions that remain deliberately open

Do not invent answers to these; obtain evidence during Phase 0 and the field pilot.

1. Which product families have enough local listing density to merit the first rich category matrix?
2. Which seller availability update interval is realistic for each category?
3. How much of the inventory is correctly linked between public Listing and BusinessProduct?
4. What is the actual cost of delivery, pickup and failed attempts by service zone and item class?
5. Which payment provider/contract supports the intended collection, verification and reconciliation model?
6. Is buyer-facing checkout active anywhere, or is CommerceOrder still a domain foundation?
7. Which merchant-selected placements are most useful without burdening shop owners?
8. What price-history period and evidence standard should support “was/now” claims under applicable Ugandan rules?
9. What local aliases and units do actual buyers and merchants use in the first pilot locations?
10. What traffic volume is sufficient for meaningful experiments? Until then, use qualitative review and conservative pilots.

---

## 25. Final product principle

Mudaala should connect the infrastructure that already exists—households, informal shops, market vendors, mobile-money systems, local language, boda riders, collection points and regional transport—into a more coherent and accountable commerce network.

It should not pretend those systems are already standardized or cheap.

The system's intelligence is successful when it:
- understands what the buyer is trying to accomplish,
- surfaces truthful and relevant products,
- makes price and availability uncertainty visible,
- offers a practical way to obtain the product,
- distributes discovery opportunity fairly,
- helps merchants maintain useful catalogues,
- records real outcomes without inventing them,
- and improves the economics of completed commerce over time.

**Build one excellent, explainable Local Commerce Intelligence layer. Let every Mudaala surface use it. Learn from real Ugandan commerce before making the model more complicated.**
