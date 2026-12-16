# Mudaala Pulse P1 — Daily Drop release

Date: 2026-12-16 (Africa/Kampala)

## Implementation

PR #571 — https://github.com/isaJrKai/mudaala-cloudflare/pull/571  
Merge commit: d20ff81a5a42e5e2271067dea16cb5b67b0a604f  
Issue: #568 — https://github.com/isaJrKai/mudaala-cloudflare/issues/568

Daily Drop adds a small public discovery shelf to unfiltered Browse, after Recently Added and before the category shelves.

## Selection rules

- Only active, unexpired, public Uganda offers published within the previous 14 days.
- Excludes seed listings/users, suspended sellers and profiles hidden by moderation through the shared public owner predicate.
- Requires at least three independent eligible shops; otherwise the endpoint returns an empty selection and the Browse shelf is hidden.
- Returns at most six products and at most one product per shop.
- Deterministic Kampala-calendar-day rotation selects a seller's product and rotates category order.
- Candidate retrieval is bounded to 300 lightweight rows; full product and shop data is fetched only for selected IDs.
- Re-checks listing eligibility and the three-shop minimum after the selected rows are hydrated, so a concurrent listing/seller change cannot leave a partial shelf below threshold.

No buyer account, session, search term, location, price, popularity or stock field is used to select the daily set. The endpoint is the same for guests and signed-in shoppers and uses a shared public cache policy.

The shelf reuses the compact listing card, existing open/save/add/shop navigation and the P0 exposure event path with a distinct `daily-drop` surface. No schema migration or new external service was added.

## Production catalogue evidence at implementation time

A read-only production aggregate query on 2026-12-16 found 10 eligible offers published in the previous 14 days across 3 shops and 3 categories. The minimum-three-shop rule therefore allowed a small shelf without padding it with stale or unrelated offers. The shelf will hide itself if the live eligible pool falls below that threshold.

## Validation on exact PR head

- Full repository validation: 104/104 steps passed.
- Focused Cloudflare Worker/public-response verification: 11/11 passed.
- workers.dev migration-routing and legacy API exclusion: 8/8 passed.
- CodeQL: passed.
- Daily Drop pure selector tests cover sparse market, stale/future/invalid/duplicate candidates, one-per-shop, category variety, deterministic day rotation, and six-item cap.
- Restricted-role API integration verified guest readability, Kampala day key, maximum result count, seller uniqueness and shared cache behavior.
- Stage 1 acceptance/browser verification passed after the harness was hardened to wait for the showroom owner's authenticated data requests and rendered state before testing the React-controlled type filter.
- Saved-search/cart and mobile notification browser journeys passed.
- Browse overflow validation passed across the repository's configured routes and viewport widths.
- Blocking dependency vulnerability audit passed.

## Release gates still required

The merge is not production deployment evidence. The guarded Cloudflare deployment must complete its production secret check, build, active-version capture, deploy, live app/database health, asset propagation, cookie-bearing authentication, and legacy-domain migration checks. The separate live release verification must also pass.

P1 remains open for settled search-intent measurement (#570), real search/relevance evaluation after reliable evidence accumulates, ranking fairness measurement, and any further buyer personalisation. Exposure-weighted ranking remains disabled; the production P0 exposure table had no recorded rows at the last evidence check.
