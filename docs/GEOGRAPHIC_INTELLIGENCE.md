# Mudaala Geographic Intelligence

## Purpose

Mudaala should use geography to make commerce discovery more relevant without reducing the marketplace to a distance-only feed. A person's selected browsing market, a shop's physical location, a listing's stated district, and a seller's service coverage are different facts and must not be conflated.

## Implemented in the first runtime slice

- Guests and signed-in users can voluntarily select a shopping district in Browse.
- The selection is stored as a coarse browser preference, validated against Mudaala's supported locations, and does not require an account.
- The main unfiltered discovery feed receives the selected district as a locality-ranking signal. It does not filter out products from other districts.
- Text search retains query relevance first and uses the selected district as a secondary tie-break before freshness.
- A dedicated local product shelf shows active listings from the selected district, while the national feed and recently-added national fallback remain available.
- The same selected district is used by the existing Recently Added shelf and its See All destination.
- The existing explicit Near me feature remains separate. It requests device location only after a user taps it; buyer coordinates are not persisted.
- The selected market is intentionally not included in saved-search criteria: it is the user's browsing context, not necessarily part of the saved product intent.

## Existing foundations reused

- Listing country, district and area fields.
- Shop profile district and area fields.
- Optional seller-provided shop coordinates, rounded by the existing API before persistence.
- Existing server-side nearest ordering and approximate distance labels.
- Existing district-first Recently Added pagination.
- Existing category preferences and fair discovery ranking.

## Not yet implemented

These capabilities require separate design and, in some cases, schema/API changes. They are not claimed as delivered by this first slice.

- Seller-defined delivery, service, collection, and supply areas.
- A normalized geographic hierarchy for country, region, district, municipality, town, and neighborhood.
- A cross-device buyer market preference stored on the buyer's account.
- Aggregated seller insights showing where discovery and enquiries originate.
- Geographic demand/supply gap analysis and expansion recommendations.
- Multi-country location datasets and market-specific currency, language, and administrative boundaries.
- Distance/travel-time or delivery-cost estimates from a routing or delivery provider.

## Product and privacy rules

1. A selected shopping district is not a home address and does not imply the person lives there.
2. Device location is never requested automatically; it remains an explicit Near me action.
3. This first slice does not send precise buyer coordinates to the server.
4. Shop coordinates remain blurred by the existing server-side storage rule and are not treated as proof of a shop's full service area.
5. A local relevance boost must not silently exclude sellers elsewhere in the country.
6. Search relevance, availability, seller quality, and buyer intent must remain stronger than geography where appropriate.
7. Seller-facing geographic insights must be aggregated and thresholded. Sellers must not see individual buyer location histories, saved products, search histories, or competitor shortlists.
8. Missing location is unknown, not evidence that a person or shop belongs to a guessed area.

## Next implementation stages

1. Add seller-managed service coverage using a structured, validated set of districts/areas, separate from physical shop location.
2. Use service coverage to label and rank listings for buyers in other districts without claiming a delivery promise the seller has not confirmed.
3. Capture consent-appropriate, privacy-preserving geographic interaction aggregates.
4. Expose seller insights only after minimum sample thresholds are met.
5. Expand location granularity and market data only when the relevant market and data source are validated.
