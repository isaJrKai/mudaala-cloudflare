# Phase 2 — African-aware home and hero merchandising

**Policy versions:** `african-home-v1`, `african-hero-v1`  
**Database migrations:** none

## Implementation

The unfiltered first-page Browse experience receives an evidence-ranked product spotlight and a diverse follow-on shelf. The hero comes from the same active public offer candidate pool as recommendations and is revalidated against public listing eligibility before it is serialized.

The selected hero is kept in `sessionStorage` for the current tab session using only a public listing ID. No buyer preference, account identity or location coordinates are stored. The API accepts that ID only if it is still in the eligible pool. Invalid, hidden, expired or out-of-stock products are suppressed and replaced with an eligible fallback. The endpoint is force-dynamic and the shared API wrapper sets private/no-store response headers.

Search, explicit category/unit/price filters, shop-only mode and later pages continue to show the buyer's requested results without inserting the home hero.

## Evidence and policy

The versioned starting weights use buyer intent/preferences, Phase 1 availability freshness, declared price-basis clarity, product information quality, buyer-confirmed completed sales, listing/seller freshness and novelty. These are deterministic priors, not calibrated or learned ranking weights.

- Unknown and stale availability remain visibly unknown/stale. Confirmed out-of-stock products cannot become the hero.
- Price clarity is not cheapness, unit-price comparability, an independently verified discount, or a claim that compare-at price was historically charged.
- Buyer-confirmed sales are a bounded operational signal, not a trust certification.
- The production schema has no authoritative service-area/fulfilment coverage model. Fulfilment is neutral/unknown; a blurred shop location is not used as proof of delivery.
- Existing impressions are measured only across the bounded candidate pool. Exposure deficit influences slate tie-breaking only, never trust or the score ahead of relevance.

Broad slate composition tries to keep the first four product placements to one per shop where four sellers are available, and limits the first twelve to two per seller where enough distinct shops exist. Product names are not guessed as canonical IDs; product deduplication is used only where a real canonical key exists.

Hero impressions and opens use the existing Kampala-day aggregate exposure table with a separate `hero` surface. No buyer, device, session or IP identity is persisted.

## Fallback and review

If no listing has a clear name, category, positive declared price/currency and supporting photo or useful description, the hero is omitted and existing discovery shelves continue. A recommendation endpoint failure does not block browse/search.

## Tests and calibration

Tests cover policy weight sums/versioning, freshness and unknown status, out-of-stock suppression, price clarity, neutral fulfilment, opportunity-deficit tie-breaking, session hero fallback, canonical duplicate suppression and seller concentration.

These weights are starting priors. Merchant/native-language validation, category freshness calibration, a real service-area/quote contract and outcome-based offline ranking evaluation are future calibration gates, not asserted as complete here.
