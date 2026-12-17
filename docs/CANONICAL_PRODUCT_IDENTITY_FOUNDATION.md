# Canonical Product Identity Foundation

**Status:** Review-branch implementation; not deployed.  
**Scope:** Exact product identity for public OFFER listings, while preserving each merchant's offer as an independent record.

## Domain contract

- `CanonicalProduct` represents the product identity shared across the marketplace.
- `Listing` remains the merchant-specific offer. Price, stock, seller, location, availability, expiry, enquiry history and sale attribution remain on their existing records.
- `BusinessProduct` remains the merchant's inventory/stock record. It is not silently converted into a canonical product or merged with another shop's inventory.
- `REQUEST` listings are not product offers and do not receive a canonical product link.

## Matching policy

The database assigns an identity only when all identity fields match exactly after conservative case and whitespace normalization: country; taxonomy ID (or category when taxonomy is absent); brand; model; listing title; unit; and the full JSONB product attributes. Null attributes remain distinct from an explicitly empty object.

The identity deliberately excludes seller, price, stock quantity, location, availability, photo, refreshed time and engagement. No fuzzy title matching, embedding similarity or AI matching is performed. This favors precision over recall: records with incomplete or inconsistent metadata can remain separate until reviewed. Different colours, conditions, models or taxonomy leaves are not combined merely because their display titles look alike.

## Backfill and write path

The migration creates canonical records for existing OFFER rows using the exact identity key, then adds a database trigger so future listing creation and identity-field edits use the same rule regardless of whether a listing came from the web app, Telegram or another ingestion path. Existing Listing rows, SaleItem snapshots, enquiries, inventory movements and seller records are never merged or deleted.

The trigger uses a deterministic canonical ID derived from the identity key. CanonicalProduct is protected by RLS and the restricted runtime-role pattern. Direct `anon` and `authenticated` Data API access is denied.

## Browse behavior in this phase

Browse collapses rows only when they belong to the same seller and exact canonical product and have matching seller-written descriptions, buyer contact details, price/discount/negotiability, unit, quantity, location and availability; neither row may have separate variants or a linked inventory record. Where all offer details match but media completeness differs, the row with more photos is retained. The same canonical product offered by different shops remains visible as separate merchant offers.

This is an incremental user experience. A later product-detail phase can present one canonical product with a comparison/selection of eligible merchant offers. That UI is not part of this change, so this phase does not hide competing shops behind a single seller.

## Limitations and release checks

- The identity key is a deterministic grouping key, not proof of global product equivalence.
- Poor or missing metadata can under-match; do not repair that with broad fuzzy matching.
- A merchant may have meaningfully different offer arrangements for one product. Browse currently keeps one row per seller/product; a future offer-management step should represent meaningful variants/terms explicitly.
- A change to an identity field moves the Listing to a newly derived canonical identity. Old canonical rows remain; orphan cleanup is separate and reviewed.
- This schema foundation does not yet add buyer event history, a recommendation decision ledger, randomized propensities or a learned reward pipeline.

Before release: run Prisma format/generate and repository CI; apply only to an isolated production-like database first; inspect linkage counts and ambiguous groups; test web/Telegram/admin listing creation and edits; verify Browse keeps competing shops visible; verify RLS and runtime grants; review rollback without deleting any Listing rows. No production migration or deployment is authorized by this branch.
