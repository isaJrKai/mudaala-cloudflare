# Mudaala merchandising grammar implementation

**Status:** Phase 1 foundation — additive implementation branch  
**Reference:** Mudaala Showroom Design Standard and Merchandising Grammar Specification, 5 December 2026

## Implemented in this phase

- A versioned, declarative registry for Editorial, Aisle, Specification and Room.
- A category resolver that respects merchant-confirmed bindings and never changes a live showroom by inference alone.
- An advisory catalogue-signal proposal function, including the large technical-catalogue Editorial block.
- Typed attribute validation, integer UGX formatting and approximate unit-price calculation.
- A token composition boundary: merchant identity values are returned separately and cannot override grammar presentation values.
- Automated tests for the above invariants.

## Deliberately not claimed

This phase does not yet persist category bindings, migrate legacy catalogue attributes, alter the public showroom renderer, enable basket/quote/viewing actions, or pass any of the user-study and performance acceptance gates. Those require schema/API/UI work and real merchant catalogues.

## Next engineering slices

1. Persist typed catalogue attributes and category-level grammar bindings with audit history.
2. Map legacy Listing attributes and ListingVariant options into typed import records without destructive conversion.
3. Integrate the registry into public and seller-preview rendering while retaining the existing 20 template identities.
4. Implement the grammar-specific buyer workflows against existing commerce APIs.
5. Add catalogue import diagnostics and merchant-confirmed preview flow.
