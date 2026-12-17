# Buyer Affinity Personalisation — First Implementation Slice

**Status:** Implemented on feature branch for review; not merged or deployed.  
**Branch:** `feat/buyer-affinity-personalisation-v1`  
**Scope:** A bounded, request-local buyer-affinity representation used by the existing Pulse Browse ranker.  
**Database changes:** One additive nullable `SavedProduct.affinitySnapshot` JSONB column with an object-shape constraint. No derived profile/vector table.

## 1. Decision

Build on Mudaala's existing buyer-controlled records rather than creating a second customer profile store or recording an unrestricted browsing history.

The first affinity representation uses five commercial dimensions:

1. **Category interest** — existing authenticated `CategoryInterest` records.
2. **Brand affinity** — brands in products the buyer has saved.
3. **Model affinity** — product models in products the buyer has saved.
4. **Product-attribute affinity** — matching scalar product attributes on saved listings, such as storage or material.
5. **Shop relationship** — shops the buyer explicitly follows.

This is a sparse, interpretable set of weighted affinities, not a neural embedding and not a claim that the database is autonomously intelligent.

## 2. Existing evidence and limits

The profile is derived only from records already belonging to the authenticated buyer:

- At most 32 category-interest rows.
- At most 40 saved products from the preceding 90 days.
- At most 40 followed shops.
- At most 32 scalar product attributes per saved or candidate listing.

Each newly saved product stores a version-1 save-time feature snapshot containing only its normalised category, brand, model and up to 32 scalar attribute pairs. The snapshot is separate from the merchant's live listing, so later listing edits do not change the buyer's recorded save evidence. The current application writes the snapshot on creation and does not update it. Legacy saves without a snapshot are ignored as affinity evidence rather than reconstructed from mutable current listing data. The migration leaves those legacy rows untouched.

Saved-product signals use a 45-day half-life and are ignored after 90 days. Existing category preferences retain their current 30-day decay. Following a shop contributes only a small bounded signal.

Array/object values and booleans in product attributes are ignored. No sensitive trait inference is performed.

## 3. Ranking integration

The existing deterministic ranker still owns:

- Public listing eligibility and visibility.
- Query relevance and explicit filters.
- Freshness, measured engagement and coarse locality.
- Exposure balancing and seller interleaving.

Buyer affinity is a small additive adjustment, capped at 8.5 score points. Its component scores and explanation reasons are retained internally for evaluation. It cannot make an ineligible listing eligible, cannot override a search query, and cannot alter trust or merchant verification.

Long-term affinity is deliberately not applied when the buyer has entered a text query or selected a category filter. Those explicit choices remain authoritative.

The profile is loaded only for authenticated buyers on unfiltered Browse when both feature flags are enabled. Guest discovery and the existing ranking path remain unchanged.

The weights and caps are conservative engineering defaults for the first controlled evaluation. They are **not** coefficients estimated from Mudaala buyer data or validated consumer-psychology parameters. Their effect on relevance, seller exposure and buyer outcomes must be measured before activation.

## 4. Release controls

Two exact opt-ins are required:

- `PULSE_RANKING_ENABLED=true`
- `BUYER_PERSONALISATION_ENABLED=true`

Unset values, misspellings, uppercase variants and whitespace-padded values remain disabled. If either flag is off, the route does not resolve a buyer session for affinity and the listing service does not query buyer profile records.

If the authenticated profile lookup fails, Browse falls back to its existing ranking rather than failing the page.

The branch does not set either flag in any production environment. Do not enable these flags until a separate release decision, staging verification and experiment-measurement design are approved.

## 5. Privacy and data boundaries

This slice does **not** add:

- Raw query storage or buyer search history.
- Impression-level buyer identifiers.
- IP, device or session tracking for personalisation.
- A persistent inferred psychological profile.
- A vector database, embeddings, model provider or new analytics service.

All profile reads are scoped to the authenticated `userId`. The derived profile exists only for one ranking request. Existing API responses remain private/no-store through the shared route wrapper, and the public listing response shape is unchanged.

The profile does not contain a buyer's precise location. Location remains request-local context governed by the existing location controls.

## 6. Verification included

The existing commerce-discovery test suite gains coverage for:

- Category, brand, model and scalar-attribute matching.
- 45-day saved-product signal decay.
- Small followed-shop boost.
- Zero change when no buyer affinity evidence exists.
- Ignoring array, object and boolean product attributes.
- Snapshot normalization and the 32-attribute bound.
- Save-time evidence remaining independent of later listing edits.
- Legacy saves without snapshots contributing no inferred product affinity.
- Fail-closed behaviour unless both exact feature flags are set.

The repository's existing CI command is `npm run test:commerce-discovery`.

These are deterministic unit tests, not evidence of improved live conversion or search satisfaction.

## 7. What is intentionally not included

- No review, payment or sale-confirmation implementation.
- No merchant XP, streak shields or gamification.
- No SADL or neural-embedding training.
- No new buyer-facing UI or explanation copy.
- No automatic profile updates from passive impressions or clicks.
- No live A/B test or production flag activation.

## 8. Acceptance and next decision

Before activation:

1. Confirm the branch CI and security checks pass.
2. Verify the query path and request latency in a non-production environment with affinity flags enabled.
3. Review whether saved-product and follow reads remain bounded under realistic account histories.
4. Design an aggregate experiment arm and guardrail measurements before changing live ranking. Existing exposure aggregates do not yet prove a personalised-vs-baseline experiment.
5. Compare ranking quality, useful product opens, saves, qualified enquiries and merchant exposure distribution. Do not optimise for impressions or clicks alone.
6. Preserve an immediate rollback by setting either feature flag to anything other than the exact string `true`.

Only after the controlled comparison should Mudaala decide whether to expand affinity dimensions, add explicit preference controls, or introduce a durable event contract. A separate schema change should be justified by a measured need, not assumed in advance.
