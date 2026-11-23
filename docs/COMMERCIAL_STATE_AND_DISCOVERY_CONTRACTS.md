# Commercial state and discovery contracts

This document records current code-backed boundaries and implementation rules.
It does not authorize a production migration, deployment or buyer-facing redesign.

## Public listings, private inventory and supplier catalogue

- A public `Listing` is a discoverable offer/request. Its asking price,
  quantity and availability text are listing information, not a stock ledger.
- A `BusinessProduct` is the merchant's private stock and sales record. It
  may link to one public listing through its unique optional `listingId`.
  The BusinessProduct balance is authoritative only for that private record.
- A `SupplierCatalogueItem` is a separate private supplier product. It is not
  a Listing and must not enter consumer Browse, ordinary product search,
  saved-search alerts, public product feeds or the retail shop catalogue.
- A `WholesaleProgrammeProduct` references exactly one source: a public
  Listing or a private SupplierCatalogueItem. Its wholesale price, unit and
  minimum quantity are retailer-facing terms, not a consumer sale price.
- Repricing, refreshing, hiding or expiring a public listing must not rewrite a
  BusinessProduct balance or a completed SaleItem snapshot. Archiving a
  BusinessProduct must not republish or remove its linked Listing.
- No unit conversion is inferred. A piece, pack, carton, sack or bale remains a
  distinct commercial unit until the merchant defines and validates a mapping.
  An enquiry or basket edit must never decrement the private stock ledger.
- ListingVariant stock and BusinessProduct stock are not implicitly linked in
  the main-branch schema. Public availability must not be represented as the
  private ledger balance until an explicit mapping exists and is tested.
- A SaleItem stores product name, unit, quantity, unit price, cost snapshot and
  line total at record time. Later product edits must not rewrite those values.

## Discovery and impression fairness

Seller round-robin/diversity is a ranking behaviour, not proof of equal
exposure. Mudaala does not currently persist a qualified impression event for
every eligible listing. Until impression semantics, deduplication and coverage
are implemented and evaluated, do not claim measured exposure fairness or
guarantee equal impressions.

The discovery path retains the full eligible candidate set to avoid silently
excluding less-recent sellers. The implementation now aggregates daily
engagement in PostgreSQL, reducing rows transferred to the Worker. Candidate
retrieval still needs query-plan evidence, representative load tests and,
if needed, a precomputed fair discovery pool before any hard cap is introduced.

## Growth Coach scheduler and delivery boundaries

- Merchant-local Growth Coach reminders are currently generated only from
  08:00 through 18:59: routine opportunities at 08:00, 11:00 and 15:00, plus
  inactivity reminders at one bounded hour between 09:00 and 18:00. This
  creates a fixed overnight quiet window from 19:00 to 07:59.
- Configurable merchant quiet hours, notification preferences and channel
  choices are not yet implemented. In-app notifications remain available;
  browser push is attempted only for an active, explicitly registered push
  subscription. Do not describe the fixed window as configurable.
- The scheduler enforces per-day dedupe keys and a four-notification cap.
  Recorded business milestones are re-evaluated from durable events and shop
  state; user-marked completion without a corresponding business event is
  only suppressed for the current dedupe window.
- Push `DELIVERED` currently means the push provider accepted the request, not
  that a browser displayed it or a person opened it. Display/open evidence
  remains a separate measurement requirement.
- Telegram enquiry delivery uses a persisted, leased message outbox with
  bounded retries. Provider timeouts can still produce at-least-once delivery;
  exactly-once external messaging is not claimed.

## Price intelligence

The current chart is a broad category asking-price indicator grouped by
selling unit and currency. Each seller contributes one median per group, so a
seller with many near-duplicate offers cannot satisfy the minimum sample alone.
The indicator is not a verified market-wide price and must never trigger
automatic repricing. Taxonomy/attribute-specific comparisons should be added
only where independent-seller samples support them; otherwise retain the broad
label and show sample coverage honestly.

## Remaining implementation work

- Define a complete public listing/variant-to-stock mapping, including unit
  conversion, reconciliation and historical behaviour.
- Define and evaluate a qualified impression event contract for discovery.
- Collect query-plan and catalogue-scale load evidence for the full-candidate
  ranker.
- Extract remaining reusable merchant operations into shared permission-checked
  application services used by web, Telegram and later Hermes.
- Complete configurable quiet-hours/channel-preference controls and physical-device
  delivery evidence; add scheduler acceptance tests for completion lifecycle and
  end-to-end notification outcomes.
