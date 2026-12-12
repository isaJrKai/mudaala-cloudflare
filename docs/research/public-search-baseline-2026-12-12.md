# Mudaala public search baseline: 12 December 2026

## Purpose

Record a small, reproducible baseline before changing product search or discovery ranking. This is a point-in-time operational snapshot, not a claim that search relevance has been measured or improved.

## Read-only catalogue snapshot

The production database was queried read-only on 12 December 2026. The query used the same core visibility conditions as public listing reads:

- listing status is `ACTIVE`;
- the listing expiry timestamp is later than the query time;
- the owning account is not suspended;
- the owner has no business profile, or the profile's moderation status is `ACTIVE`.

The snapshot returned:

| Measure | Count |
|---|---:|
| Active, unexpired public listings | 20 |
| Distinct sellers represented | 6 |
| Seed listings | 0 |
| Non-seed listings | 20 |
| Listings with a non-empty title | 20 |
| Listings with a non-empty description | 20 |
| Listings with a brand field | 15 |
| Listings with a model field | 0 |
| Listings with non-empty structured attributes | 5 |
| Active public product variants | 0 |
| Listings with at least one active public variant | 0 |
| Listings with a non-empty photos JSON field | 20 |

### Category distribution

| Category | Type | Active listings | Distinct sellers |
|---|---|---:|---:|
| Other | Offer | 7 | 1 |
| Clothes & apparel | Offer | 6 | 2 |
| Electronics | Offer | 5 | 2 |
| Food & groceries | Offer | 1 | 1 |
| Food & groceries | Request | 1 | 1 |

Distinct sellers across the full catalogue: 6. Seller counts in category rows are not additive because one seller may list in multiple categories.

### Structured attribute coverage

Among the five listings with non-empty JSON attributes, the stored keys were:

| Attribute key | Listings |
|---|---:|
| condition | 4 |
| material | 4 |
| colour | 3 |
| shoeSize | 1 |

No model values were present in the sampled public catalogue, even though the Listing model has a dedicated `model` field.

### Variant coverage

A second read-only query of the `ListingVariant` relation returned 0 active public variants across 0 active public listings. The application supports seller-defined variant labels, option key/value pairs and optional SKUs, but there is no live variant catalogue to evaluate yet. Variant-option search is therefore recorded as a follow-on once sellers begin publishing variants, rather than adding a more expensive relation scan to the current search path without production examples.

## Search implementation observations

A read-only code review of the current `main` branch found:

- Public listing search is guest-accessible and rate-limited.
- Search already supports normalized text, Unicode compatibility normalization, a curated synonym/category vocabulary, local price intent parsing, filters and pagination.
- The primary text-query candidate predicate searches title, description, category, area and county.
- Dedicated `brand` and `model` columns were not included in that text-query predicate or the relevance score.
- Category-specific scalar attributes were not included in the shared search-match helper.
- The default text-search ranking uses a bounded candidate window of 500 rows. At this snapshot, the active public catalogue is well below that cap; a larger search index is not presently justified by this count alone.
- The general discovery feed has a seller-interleaving ranker, but the text-query path did not apply a bounded preference against repeated same-shop results.

## Work in this PR

This PR makes only bounded application-code changes:

1. Include dedicated brand and model fields in text-search candidate matching and relevance scoring.
2. Include bounded scalar taxonomy attributes in normalized fallback matching and saved-search matching. Nested objects and arrays are ignored; at most 32 key/value pairs and bounded key/value lengths are inspected.
3. Add a bounded shop-diversity preference: a different shop from the previous two results may be preferred only when its next result is within three remaining positions. Each shop's internal relevance order is preserved.
4. Expand the curated Ugandan vocabulary for terms such as dodo, nakati, sukuma wiki, groundnuts, simsim, Irish potatoes and posho.
5. Add deterministic regression tests for local search intent, metadata matching and shop diversity.

No production database schema change, extension installation, migration, paid search service, embedding service, vector database, or buyer-level query logging is introduced.

## What this baseline does not prove

- It does not measure real-world search relevance, conversion, zero-result rates or search latency.
- It does not prove that the live UI or API returns the intended results for every query.
- It does not provide enough inventory to judge a large-scale fairness model.
- It does not establish that all sellers have accurate brand/model/attribute data.
- It does not imply a typo-tolerant search feature has been implemented.

## Next evaluation steps

After the Priority 1 backup and isolated restore are verified:

1. Run read-only live API tests for brand, model, local vocabulary, category synonyms, UGX price intent, Unicode variants, empty results and shop name lookup.
2. Build a small human-reviewed Ugandan search benchmark using generic or anonymised queries; do not store raw buyer histories.
3. Compare baseline and candidate top results for relevance, shop coverage and no-result behaviour.
4. Reassess the 500-candidate limit and indexing only when catalogue size and query evidence justify it.
5. Revisit variant-option matching when the first public listings use variants; current public variant count is zero.
6. Consider typo recovery only with a controlled distance threshold and false-positive evaluation.

The owner has explicitly authorized this bounded, read-only-search release to precede backup completion. The backup and isolated restore gap remains open; defer further high-risk or data-changing priorities until recovery is proven.
