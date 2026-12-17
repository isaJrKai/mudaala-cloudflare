# Buyer, Shop and Niche Intelligence — First Implementation Slice

**Status:** Implemented on feature branch for review; not merged or deployed.  
**Branch:** `feat/buyer-affinity-personalisation-v1`  
**Scope:** A bounded, request-local buyer-affinity representation used by the existing Pulse Browse ranker.  
**Database changes:** One additive nullable `SavedProduct.affinitySnapshot` JSONB column with an object-shape constraint. No derived profile/vector table.

## 1. Decision

Build on Mudaala's existing buyer-controlled records rather than creating a second customer profile store or recording an unrestricted browsing history.

The first buyer representation uses overlapping commercial dimensions rather than assigning each person to one fixed segment. Precise model, facet and price comparisons require a recognised taxonomy leaf; a broad category alone is not enough to establish that two similarly named fields refer to the same product subset:

1. **Broad category interest** — existing authenticated `CategoryInterest` records.
2. **Hierarchical niche affinity** — saved product taxonomy leaves contribute strongly to the exact niche and more weakly to parent and root categories.
3. **Brand affinity** — brand preference is shared cautiously across a taxonomy path, so a brand signal may transfer between related subsets without becoming universal.
4. **Model affinity** — product models are scoped to their product niche.
5. **Category-specific facets** — scalar attributes such as storage, material, skin type, shoe size or pack size are scoped to the taxonomy leaf that defines them.
6. **Price range** — saved price anchors are compared only within the same taxonomy leaf, currency and selling unit, preventing a price-per-kilogram preference from leaking into one-off appliance prices.
7. **Shop relationships** — explicitly followed shops, the shop that supplied an explicitly saved product, and a shop with a buyer-confirmed completed purchase remain separate, small signals.

This is a sparse, interpretable, multidimensional representation. It does not force a buyer into a single persona, and it is not a dense neural embedding.

## 2. Existing evidence and limits

The profile is derived only from records already belonging to the authenticated buyer:

- At most 32 category-interest rows.
- At most 40 saved products from the preceding 90 days.
- At most 40 followed shops.
- At most 32 scalar product attributes per saved or candidate listing.
- Up to 12 active catalogue niche groups per candidate shop, with a full-catalogue denominator.

Each newly saved product stores a version-4 save-time feature snapshot containing its normalised root category, taxonomy leaf, shop owner ID, brand, model, up to 32 scalar attribute pairs, price, currency and selling unit. Price evidence is only compared within the same taxonomy leaf, currency and unit; it is a relative similarity signal, not a claim about affordability. The snapshot is separate from the merchant's live listing, so later listing edits do not change the buyer's recorded save evidence. The current application writes the snapshot on creation and does not update it. Legacy saves without a snapshot are ignored as affinity evidence rather than reconstructed from mutable current listing data. Taxonomy-less snapshots may contribute broad-category and weak legacy brand evidence, but do not establish model, facet or price matches. The migration leaves those legacy rows untouched.

Saved-product signals use a 45-day half-life and are ignored after 90 days. Existing category preferences retain their current 30-day decay. Following a shop contributes only a small bounded signal. Saving a product also preserves its shop owner ID at save time, so repeat saves can create a small buyer-to-shop affinity without assuming that every product from that shop is relevant.

Newly saved price anchors are bounded to the same taxonomy leaf, currency and selling unit. The ranker compares candidate prices to those anchors using a smooth logarithmic distance; it never compares unlike units or currencies and does not infer income or personal financial status. An authenticated buyer-confirmed completed sale linked to that buyer's own enquiry adds a small shop relationship signal.

### Shop niche representation

A shop is not represented by one `BusinessProfile.category` value. That field is self-declared and broad; the actual active public offer catalogue can show several distinct product niches.

For the candidate shops in a personalised Browse request, Mudaala builds a request-local signature from active public offers grouped by taxonomy leaf. It keeps up to 12 strongest niche groups per shop, but retains the full active-offer count as the denominator. The signature therefore describes a multi-category shop without inflating the importance of its top categories.

A shop needs at least three active public offers overall, and a particular taxonomy niche needs at least two offers before that niche receives catalogue-specialization credit. One isolated offer proves that a product is listed, not that the shop specialises in its niche. Shops with fewer than three total offers may receive only a tiny declared-category fallback (capped at 0.2 points); singleton niches within larger catalogues remain unknown.

The product's own buyer affinity and the shop's niche share are both considered. A phone listing from a shop with a strong smartphone subset can receive a small additional match; an unrelated listing from that same shop does not inherit the phone niche's boost.

Array/object values and booleans in product attributes are ignored. No sensitive trait inference is performed.

## 3. Ranking integration

The existing deterministic ranker still owns:

- Public listing eligibility and visibility.
- Query relevance and explicit filters.
- Freshness, measured engagement and coarse locality.
- Exposure balancing and seller interleaving.

Buyer/product affinity is capped at 7 points and shop-niche fit at 1.5 points; together they remain capped at 8.5. Separate from personalisation, Pulse-only operational signals are capped independently: availability/service-area fit is bounded to +0.8 / -0.8, and authenticated buyer enquiry plus buyer-confirmed completed-sale evidence is capped at +1.6. They use only explicit listing availability, taxonomy-defined service/coverage-area attributes and authenticated commerce records. Buyer-confirmed sales require a CONFIRMED sale-confirmation outcome linked to the buyer's own enquiry. These signals apply to OFFER listings only and are disabled unless Pulse ranking is explicitly enabled. They do not establish seller verification or guaranteed service quality.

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
- A dense embedding model, vector database, model provider or new analytics service.

All profile reads are scoped to the authenticated `userId`. The derived profile exists only for one ranking request. Existing API responses remain private/no-store through the shared route wrapper, and the public listing response shape is unchanged.

The profile does not contain a buyer's precise location. Location remains request-local context governed by the existing location controls.

## 6. Verification included

The existing commerce-discovery test suite gains coverage for:

- Category, brand, model and scalar-attribute matching.
- 45-day saved-product signal decay.
- Small followed-shop boost and buyer-to-shop affinity from saved products.
- Zero change when no buyer affinity evidence exists.
- Ignoring array, object and boolean product attributes.
- Snapshot normalization, taxonomy path and shop-owner capture, price/currency/unit preservation, and the 32-attribute bound.
- Exact-leaf preference matching, weaker sibling/parent transfer and category-specific facet isolation.
- Multi-niche shop profiles, minimum total-catalogue and per-niche evidence thresholds, specialist-vs-general shop comparison and per-shop ranking contribution.
- Exact-area availability/service fit, category/currency/unit-scoped price similarity, authenticated buyer enquiry evidence, buyer-confirmed completed-sale evidence, Pulse fail-closed gating and exclusion of REQUEST listings.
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
5. Compare ranking quality, useful product opens, saves, authenticated buyer enquiries and merchant exposure distribution. Do not optimise for impressions or clicks alone.
6. Preserve an immediate rollback by setting either feature flag to anything other than the exact string `true`.

Only after the controlled comparison should Mudaala decide whether to expand affinity dimensions, add explicit preference controls, or introduce a durable event contract. The next evidence gaps are fulfilment completion and post-purchase satisfaction. The current schema has no buyer-confirmed delivery/fulfilment state or transaction-linked satisfaction rating for these consumer listings, so this implementation deliberately does not fabricate either signal. Add those only with an explicit, privacy-safe post-purchase evidence contract and clear buyer verification. A separate schema change should be justified by a measured need, not assumed in advance.
