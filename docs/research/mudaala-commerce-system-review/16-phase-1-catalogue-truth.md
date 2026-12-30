# Phase 1 — catalogue truth foundation

Status: implementation slice added on `feat/phase-1-local-catalogue-truth-2026-12-30`.
This document describes the proposed code change; it is not a production
release record. CI and review are still required before merge or deployment.

## Implemented in this slice

- Public listing availability is interpreted using its existing seller-update
  timestamp. A status without a valid timestamp is shown as unconfirmed.
- Food/grocery, prepared-food-drinks and farm-produce offers use a 12-hour initial freshness window.
- Electronics use a 7-day initial freshness window.
- Other categories use a 72-hour initial freshness window.
- Old reports remain visible as historical shop evidence, but are labelled
  stale and accompanied by a request to reconfirm with the shop.
- Materially future-dated and invalid timestamps are not accepted as freshness
  evidence. A five-minute clock-skew allowance is clamped to zero.
- The policy is deterministic and dependency-free, with boundary tests.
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
- BusinessProduct stock is not copied to public Listing availability. The
  optional listing link is a relationship, not proof that inventory writes
  already propagate to the public catalogue.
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
  blocked while tracked inventory is authoritative.
- Variant availability is derived from that exact variant's stock quantity
  when tracking is enabled. Variantless BusinessProduct stock can never be
  attached to a listing that has variants.
- Stale evidence does not automatically hide a listing from general browsing.
  It is displayed with uncertainty; urgent search and order acceptance need
  stronger evidence in a later stage.
- No seller data, stock balance, price or order is changed by this policy.

## Remaining Phase 1 gates

1. Complete a merchant-reviewed catalogue alias set. Do not publish guessed
   Luganda, Swahili or other local-language synonyms as if native-reviewed.
2. Integrate the exact physical-unit helper into category-aware search and
   comparison only where product identity and unit semantics both match.
   Never equate pieces, packs, cartons, sacks or bales.
3. Run end-to-end database-backed tests for stock-link creation, concurrent
   listing edits, stock corrections, sale returns/voids and failure rollback.
   The helper-level and CI regression coverage now exercise the policy and
   transaction contract, but do not replace a production-like integration run.
4. Add item-level price observations before describing a seller reference
   price as a verified historical discount. Category median snapshots are not
   an item's price history.
5. Evaluate the freshness windows and buyer-facing language with merchants
   across more than Kampala before treating them as calibrated.

## Production safety

This implementation requires no database migration. It changes availability
only inside the same transaction as an explicitly linked stock operation;
it does not expose stock quantities, rewrite historical sales, or backfill
legacy links. Merge and deploy only after pull-request CI, code review and
a production smoke check.
