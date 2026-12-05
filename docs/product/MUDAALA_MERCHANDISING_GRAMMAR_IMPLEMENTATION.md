# Mudaala merchandising grammar implementation

**Status:** Phase 1 foundation — additive implementation branch  
**Reference:** Mudaala Showroom Design Standard and Merchandising Grammar Specification, 5 December 2026

## Implemented in this phase

- A versioned, declarative registry for Editorial, Aisle, Specification and Room.
- A category resolver that respects merchant-confirmed bindings and never changes a live showroom by inference alone.
- An advisory catalogue-signal proposal function, including the large technical-catalogue Editorial block.
- Typed attribute validation, integer UGX formatting and approximate unit-price calculation.
- A token composition boundary: merchant identity values are returned separately and cannot override grammar presentation values.
- PostgreSQL models and additive migrations for typed listing attributes, category-level grammar bindings, append-only assignment history and quantity price tiers.
- Seller-authenticated GET/POST API for reading and explicitly confirming category grammar assignments.
- Owner-scoped listing merchandising API for replacing validated typed attributes and non-overlapping quantity price tiers.
- Seller showroom editor category control for reviewing the category suggestion, comparing two compact layouts with real products from that category, and explicitly confirming a grammar.
- Public showroom payloads now include typed attributes, wholesale price tiers and category grammar bindings.
- Public showroom rendering groups products by category and applies the matching grammar: Editorial portrait cards, Aisle square compact cards with live per-shop basket steppers and search, Specification data rows with quantity-tier prices and search, and Room landscape scenes.
- Automated tests for the grammar and data rules; CI migration checks are being added to prove the SQL/RLS contract.

## Deliberately not claimed

This phase does not yet migrate legacy catalogue JSON into typed rows, implement hardware quote submission or furniture viewing/fit workflows, deliver the merchant-side side-by-side grammar confirmation UI, or pass any of the user-study and performance acceptance gates. Those require further API/UI work and real merchant catalogues.

## Next engineering slices

1. Persist typed catalogue attributes and category-level grammar bindings with audit history.
2. Map legacy Listing attributes and ListingVariant options into typed import records without destructive conversion.
3. Integrate the registry into public and seller-preview rendering while retaining the existing 20 template identities.
4. Implement the grammar-specific buyer workflows against existing commerce APIs.
5. Add catalogue import diagnostics and merchant-confirmed preview flow.
