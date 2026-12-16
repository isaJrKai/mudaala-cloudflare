# Mudaala P2.2 — Price Pulse evidence hardening

Date: 2026-12-16 (Africa/Kampala)

## Production baseline (read-only)

Project: Mudaala production Supabase project `xuzdkfqahshokenlgvjh`.

- `PriceSnapshot` contained 0 rows at audit time.
- The active public catalogue contained 24 eligible offers across 7 independent shops.
- No category + unit + currency group reached the five-independent-shop minimum:
  - textiles/clothing, piece: 9 offers from 3 shops
  - electronics, piece: 7 offers from 2 shops
  - food/groceries, kg: 1 offer from 1 shop
  - other, litre: 6 offers from 1 shop
  - other, piece: 1 offer from 1 shop
- Therefore no honest market median or price movement could be shown yet. The empty state is correct; no sample data was inserted and no production records were changed.

## Existing evidence pipeline

- The Worker schedules the maintenance sweep daily at 03:00 UTC (06:00 Africa/Kampala).
- The sweep calls `recordPriceSnapshots()`.
- Only active public OFFER listings with a disclosed price and unit are eligible.
- Each shop contributes one median per category/unit/currency group, irrespective of how many duplicate offers it posts.
- A snapshot is written only with at least five independent shops.
- The persisted median is the median of shop medians; currencies and selling units are never mixed.
- `PriceSnapshot` has RLS enabled. Direct `anon` and `authenticated` API roles are denied by policy; the restricted `mudaala_runtime` role is explicitly allowed.

## P2.2 changes in this PR

- Hide a trend series when its latest snapshot is more than two Kampala calendar days old.
- Hide market movers when their latest observation is older than the same freshness window.
- Keep missing days as gaps in the chart instead of drawing a continuous line across unobserved days.
- Build and label the seven-day chart axis using Africa/Kampala calendar dates, not the browser's local timezone.
- Correct buyer-facing and screen-reader copy: the threshold counts independent shops, not listings.

## Deliberate limits

- No price is inferred from requests, showroom-only items, undisclosed prices, or unpriced offers.
- No production price rows are fabricated or backfilled.
- No automatic repricing, price recommendations, or seller-specific price disclosure is introduced.
- A category with fewer than five independent shops stays quiet. The interface does not turn thin evidence into a market claim.
- This PR adds no schema migration, no new navigation item, and no new third-party service.

## Verification

CI and production release verification are tracked on the PR. A successful merge alone is not deployment evidence; the guarded Cloudflare production deployment and independent live verification must both pass before this work is called live.
