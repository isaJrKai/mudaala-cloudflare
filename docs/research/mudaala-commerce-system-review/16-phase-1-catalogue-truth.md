# Phase 1 — catalogue truth foundation

Status: implementation slice added on `feat/phase-1-local-catalogue-truth-2026-12-30`.
This document describes the proposed code change; it is not a production
release record. CI and review are still required before merge or deployment.

## Implemented in this slice

- Public listing availability is interpreted using its existing seller-update
  timestamp. A status without a valid timestamp is shown as unconfirmed.
- Food/grocery, prepared-food-drinks and farm-produce offers use a 12-hour\n  initial freshness window.
- Electronics use a 7-day initial freshness window.
- Other categories use a 72-hour initial freshness window.
- Old reports remain visible as historical shop evidence, but are labelled
  stale and accompanied by a request to reconfirm with the shop.
- Materially future-dated and invalid timestamps are not accepted as freshness
  evidence. A five-minute clock-skew allowance is clamped to zero.
- The policy is deterministic and dependency-free, with boundary tests.
- Existing taxonomy validation is reused for category-specific attribute
  constraints; this phase does not create a second product-attribute schema.
- Exact physical-unit comparability is now available for mass
  (gram/kg/tonne), liquid volume (ml/litre/cubic-metre), length
  (metre/yard/foot/inch) and square metres. Arithmetic uses integer-scaled
  quantities and exact factors rather than binary floating point.
- Count, package, carton, bag, sack, crate, bottle, jerrycan and gallon units
  remain incomparable because their contents or definitions are not fixed.
- Existing search synonyms are extracted into a provenance-aware catalogue term
  registry. They retain existing search behavior but are marked
  `LEGACY_UNREVIEWED` with language tag `und` until merchants/native speakers
  confirm their meaning, spelling and locale.

These windows are operational starting points from the catalogue intelligence
design, not calibrated probabilities. They must be evaluated against actual
seller reconfirmation and buyer outcomes before being used as a hard ranking or
checkout gate.

## Boundaries deliberately preserved

- `UNKNOWN` is not converted to `IN_STOCK`.
- Listing quantity is not treated as remaining stock.
- A BusinessProduct stock quantity is never copied to the public Listing.
  Only the availability state is published, and only through its explicit,
  validated one-to-one link.
- ListingVariant inventory remains a separate source and is not silently
  merged into BusinessProduct stock.
- A tracked BusinessProduct updates only its explicitly linked, variantless
  public offer. Only the state is published; its exact stock quantity remains
  private. Ownership, offer type, unit, currency and variant absence are checked
  in the same transaction.
- Stock adjustments, tracked sales, returns (through the shared adjustment
  path) and sale void reversals refresh the linked listing atomically.
- Unlinking, archiving or disabling inventory tracking clears the
  inventory-derived listing state to UNKNOWN. Manual availability edits are
  blocked while tracked inventory is authoritative; the seller's My Listings
  control visibly indicates when availability is stock-managed and returns
  when the link is removed.
- Variant availability is derived from that exact variant's own stock
  quantity when tracking is enabled, including through the dedicated variant
  API. Generic BusinessProduct stock can never be attached to a listing that
  has variants. Public buyer views show the state, not the numeric variant
  balance.
- Stale evidence does not automatically hide a listing from general browsing.
  It is displayed with uncertainty; urgent search and order acceptance need
  stronger evidence in a later stage.
- No historical BusinessProduct stock, sale, listing or order record is
  backfilled or rewritten. The pre-existing stock operations still change
  their own ledger as intended; this new contract updates only the linked
  listing's availability state in the same transaction.

## Human review and rollout gates

1. Complete merchant/native-speaker review of the extracted legacy catalogue
   vocabulary before assigning Luganda, Swahili or other language tags or
   promoting any term to reviewed status. No translation has been invented.
2. Evaluate the initial freshness windows and buyer-facing language with
   merchants outside Kampala before treating them as calibrated. The 12-hour,
   72-hour and 7-day windows are starting hypotheses, not measured truths.
3. Run the database-backed API workflow against a staging deployment and
   observe the linked stock lifecycle before production rollout.

## Later integration opportunities

- Apply exact physical-unit comparison to category-aware cross-offer
  comparison only when product identity and unit semantics both match. The
  helper currently provides safe normalization primitives; it does not
  broaden keyword search or equate package/count units.
- Item-level historical price observations belong to a separate price-integrity
  stage. A category median snapshot is not a seller's item price history.

## Production safety

This implementation requires no database migration. It publishes only
availability state from explicitly linked tracked stock, never the private
BusinessProduct quantity. It does not rewrite historical sales or backfill
legacy links. Merge and deploy only after pull-request CI and review; production
rollout remains a separate gate with a post-deployment stock/listing smoke test.
