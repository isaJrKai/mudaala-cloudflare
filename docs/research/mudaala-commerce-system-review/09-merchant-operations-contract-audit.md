# Mudaala Merchant Operations — Deep Contract Audit

**Review date:** 11 December 2026  
**Reviewed application-code baseline:** `7821c0fbfcd62703e0150b5f7787ae947796972f`  
**Scope:** Read-only trace of the existing Sales & stock UI, API adapters, domain operations, Prisma records and project acceptance checklist. No application code, schema, production data or deployment was changed.

## 1. Verdict

Mudaala has a sound transactional core for recording a merchant's sale and changing stock. The larger risk is now the boundary between that core and daily merchant use: some critical business rules are not protected when a product is edited, and the current screen exposes only part of what the API can do.

This is not a reason to replace the business-records system or build another POS. The next step is to protect the existing ledger's meaning, then make the current Sales & stock workflow complete enough for real merchant use.

## 2. What is already strong

The current implementation has useful controls:

- Seller identity comes from the authenticated session. Product reads and mutations are scoped to that seller.
- Sale creation checks that every product is active and owned by the seller, enforces one currency per sale, validates an optional enquiry belongs to the merchant, and rejects a product/listing mismatch.
- Sale, line snapshots and tracked-stock decrements are written in one transaction. A tracked sale writes a corresponding `SALE` stock movement. A failed stock check rolls back the transaction.
- Sale requests can carry an idempotency key and a fingerprint. A retry with the same key and same normalized content returns the original sale; different content is rejected.
- Manual stock operations conditionally prevent the balance from going below zero. An idempotency key protects retries, and the balance mutation and movement record share a transaction.
- Voiding is a compensating operation: it changes a completed sale to `VOIDED` and restores only stock represented by original `SALE` movements. It records reversal movements instead of deleting the old movements.
- Sale lines preserve product name, unit, quantity, price and optional cost at the time of sale. This protects historical sale reporting when the current product name or price changes.

Relevant implementation: [business-records schemas](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/business-records.ts), [merchant operations](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/merchant-operations.ts), [sales API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/sales/route.ts), [stock API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/business-products/%5Bid%5D/stock/route.ts), [void API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/sales/%5Bid%5D/void/route.ts).

## 3. Data-integrity gaps to close before relying on the ledger

### A. Product unit can change after stock movements exist

The product update schema accepts a new `unit` at any time. The `StockMovement` record stores a quantity delta but no unit snapshot. By contrast, `SaleItem` stores the unit used for that sale.

Example: a merchant starts with 12 cartons, records a sale and a restock, then edits the stock item unit from carton to piece. The current stock balance and every historic movement now appear to be pieces, even though the old quantities were cartons. No conversion or physical recount is recorded.

**Required rule:** once a product has any stock movement, its unit must not be silently changed. Either block the edit and tell the merchant to create a separate stock item, or provide a separately designed conversion/reconciliation operation that records the old unit, new unit, conversion ratio, physical count and responsible actor. Do not silently multiply or divide the balance.

### B. Inventory tracking can be toggled without reconciling the balance

The product PATCH schema allows `trackInventory` to change. Sale recording decrements stock only while that flag is true. If a merchant turns tracking off, subsequent sales do not create sale stock movements or reduce the displayed balance. Turning it on again can make the old balance look current when it is not.

**Required rule:** define a safe state transition. At minimum, changing a product with movement history between tracked and untracked states must require an explicit stock-count reconciliation or be blocked. The UI must explain whether the displayed quantity is authoritative, frozen or unknown. A boolean toggle alone is not enough.

### C. Public listing-to-stock mapping exists in the model but not in the seller CRUD flow

The Prisma model has an optional unique `BusinessProduct.listingId`. However, the current seller create schema, product POST route, update schema and product PATCH route do not accept or set that field. Code search found the relation used by sale/affiliate logic and test fixtures, but no merchant-facing write path in the current product CRUD flow.

So the data model describes a link that a merchant cannot currently create from Sales & stock. Do not mistake the existence of the foreign key for a working product-mapping feature.

Before exposing a mapping control, settle the contract:
- Does one public listing represent exactly one stock item?
- How should listing variants map to independently tracked stock? The present relation is one-to-one at listing level, while variant inventory is separate from the BusinessProduct ledger.
- Which price and availability remain authoritative on each surface?
- What happens when a listing is hidden, expired, deleted or repriced?
- How is same-owner ownership enforced on the mapping write?

Do not auto-link by matching names or SKUs.

### D. The current sale form records one product line per sale

The API accepts up to 50 distinct product lines in one sale, but the current Sales & stock component submits an array containing only the selected product. A merchant selling a basket of different items must record multiple separate Sale records.

That makes the user do extra work and can inflate the number of recorded “sales” compared with actual customer transactions. It also weakens ticket-level revenue and basket analysis.

**Required direction:** keep one simple “Record sale” flow, but let the merchant add multiple product lines before saving one completed transaction. Aggregate repeated quantities of the same product into one line. Preserve one channel, one timestamp, one optional enquiry and one currency per sale. Retain the API's atomic stock checks across all lines.

### E. The UI only exposes restocking, not the full stock correction vocabulary

The stock API schema supports `RESTOCK`, `RETURN`, `ADJUSTMENT`, `DAMAGE` and `CORRECTION`. The current screen exposes a Restock action and posts only `RESTOCK`. A merchant cannot use the normal screen to record damaged goods, a customer return, a physical count variance or a correction.

**Required direction:** do not expose five confusing buttons. Add one clear stock-adjustment action with a small reason/type choice and quantity direction. Every change must remain an immutable movement, require a useful note for exceptional corrections, respect ownership and idempotency, and never let the merchant type a replacement balance without a traceable movement.

### F. “Low-stock alert” currently means an in-screen warning

The panel derives low-stock products from the current product response and displays a warning while the Sales & stock screen is open. It requires a tracked product, a positive threshold and a balance at or below that threshold. The inspected path does not establish a durable alert, notification lifecycle or push delivery.

That is useful as a screen warning, but it is not yet a dependable alert for a merchant who is not looking at the app.

**Required direction:** first prove the on-screen rule and threshold behaviour. Then, only if merchants need it, use the existing Notifications system for a single threshold-crossing alert. Deduplicate while the product remains low; re-arm only after stock rises above the threshold; resolve/archive stale alerts when the item is archived or tracking is disabled. Do not add another notification engine.

### G. The screen hides the reason for a void

The API requires a reason, but the current button submits the same fixed text for every void. The backend restores tracked quantities and stores the reason in the sale notes, but the merchant cannot explain whether the entry was a duplicate, wrong quantity, wrong product or another error from the screen.

**Required direction:** ask for a short reason at the point of voiding, show the exact sale being voided, and explain that tracked stock will be restored. Keep the original sale and its movements visible. Add an explicit audit-coverage test for this privileged ledger action.

## 4. Buyer confirmation must retain its correct meaning

The current confirmation request requires a completed sale linked to an enquiry with a reachable buyer destination. It creates a one-time token, stores only its digest, and expires the link after seven days. A buyer can confirm receipt or dispute the seller's record.

This is a useful evidence layer, but it is deliberately not universal:
- Direct WhatsApp, phone and in-person sales can be recorded without a Mudaala enquiry.
- Without a linked, reachable buyer, the sale remains recorded but cannot use this confirmation flow.
- Buyer confirmation means the buyer reported receipt; it does not prove payment, settlement or that Mudaala handled money.

Keep those distinctions in the UI and analytics. Do not turn a seller-entered sale or a confirmation click into a payment claim.

## 5. Regression tests needed before changing the workflow

The project checklist records existing API coverage for ownership, stock consistency, idempotency, oversell prevention, profit calculations, voids, stock history and CSV export. The additional risks found in this review need explicit regression cases:

| Test | Expected invariant |
|---|---|
| Change unit after opening/restock/sale movement | Rejected or handled by a separately audited conversion; historic quantities never change meaning silently |
| Toggle tracking off, record a sale, then toggle on | The system blocks or requires physical reconciliation; no stale balance is presented as current |
| Two simultaneous sales compete for the last units | At most the available quantity is sold; failed transaction leaves no partial SaleItem or movement |
| Same sale idempotency key, same payload, concurrent requests | Exactly one sale and one set of movements; both callers receive the same result |
| Same key, different sale content | Conflict; original sale and stock remain unchanged |
| Multi-line sale where a later line is out of stock | Entire sale rolls back; no earlier line remains deducted |
| Two simultaneous void requests | Only one void and one set of reversal movements |
| Void after later restocks or other sales | Only the original sale movements are reversed |
| Link an item to another merchant's listing | Denied; no cross-tenant reference is written |
| Low-stock threshold crossing, remaining low, recovery and re-crossing | One active alert per low-stock episode; recovery resolves it and a new crossing may alert again |
| Export after sale, adjustment and void | CSV preserves sale status and all movement evidence; no destructive rewriting |

These are code/integration tests. They do not replace the physical-phone acceptance test.

## 6. Practical acceptance run — one controlled merchant, one device

The [Master Checklist](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/MASTER_CHECKLIST.md) still leaves the real signed-in My Business/physical-phone run incomplete. Use a founder-controlled test shop and controlled products; do not involve an unsuspecting buyer or send confirmation links to a real customer.

1. Create a test stock item with a known unit, selling price, cost, opening quantity and reorder threshold.
2. Confirm opening quantity and opening movement agree.
3. Restock once; verify the balance and movement history.
4. Record a completed in-person sale; verify the Sale, SaleItem and stock decrement.
5. Attempt an oversell; verify the error and unchanged balance.
6. Record a multi-product basket once the UI supports it; verify one sale with multiple lines and atomic deductions.
7. Record a return/damage/count correction once the UI supports it; verify the movement reason and balance.
8. Void a test sale; verify a visible void reason, one reversal per original tracked movement and no deletion of history.
9. Test threshold warning, CSV downloads, back navigation, small-screen layout, loading/errors and retry behaviour.
10. Reconcile opening stock + movements to the final on-screen balance and exported CSV.

Do not write test records into production until the founder explicitly approves the test account, products and cleanup/retention approach. Do not delete ledger evidence merely to make a test account look clean.

## 7. Recommended order

1. **P0 — Reconcile production sales evidence.** The production snapshot previously showed zero Sale and StockMovement records, while earlier operating reports mentioned sales. Establish the canonical source and period before interpreting the discrepancy.
2. **P0 — Protect the ledger's meaning.** Resolve unit changes and tracking-toggle transitions. These can corrupt the interpretation of existing records even when individual transactions are atomic.
3. **P0 — Complete the physical-phone acceptance run.** The current checklist explicitly leaves it open.
4. **P1 — Complete the merchant workflow.** Multi-line sale entry, stock corrections/returns/damage, meaningful void reasons and a clear low-stock lifecycle.
5. **P1 — Decide whether and how to expose listing-to-stock mapping.** Include variant semantics and same-owner enforcement before adding a selector.
6. **P2 — Extend buyer-confirmation coverage only where a real, reachable buyer relationship exists.** Keep it separate from payment verification.

## 8. Scope guard

This is a review and verification plan, not authorisation for a migration or feature expansion. Respect the active reliability/database-privilege execution gates in the Master Checklist. No new POS, ERP, payment processor, notification engine or duplicate product catalogue is recommended.

**The ledger is only trustworthy when its numbers keep the same meaning over time and the merchant can record the real events that change them.**
