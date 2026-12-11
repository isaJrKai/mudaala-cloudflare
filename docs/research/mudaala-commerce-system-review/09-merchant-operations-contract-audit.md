# Mudaala Merchant Operations — Deep Contract Audit

**Review date:** 11 December 2026  
**Application-code baseline:** `7821c0fbfcd62703e0150b5f7787ae947796972f`  
**Scope:** Read-only review of Sales & stock UI, APIs, domain operations, Prisma records and the project checklist. No app code, schema, production data or deployment was changed.

## 1. Verdict

Mudaala has a sound transactional core for recording sales and changing stock. The larger risks now sit between that core and daily merchant use: product edits can change the meaning of old stock records, and the current screen exposes only part of the API.

Do not replace this system or build another POS. Protect the ledger, then complete the current workflow.

## 2. What is already strong

- Seller identity comes from the authenticated session; product reads and mutations are owner-scoped.
- Sale creation validates active seller-owned products, one currency, enquiry ownership and product/listing consistency.
- Sale, line snapshots, tracked-stock decrement and SALE movement commit in one transaction. Failed stock checks roll back.
- Idempotency keys are fingerprinted: same key/payload replays the original result; different content is rejected.
- Stock mutations prevent negative balances and write movements transactionally.
- Voiding changes a completed sale to VOIDED and restores only stock from its original SALE movements, writing reversals instead of deleting history.
- SaleItem preserves product name, unit, quantity, price and optional cost at sale time.

Code: [business-record schemas](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/business-records.ts) · [merchant operations](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/merchant-operations.ts) · [sales API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/sales/route.ts) · [stock API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/business-products/%5Bid%5D/stock/route.ts) · [void API](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/sales/%5Bid%5D/void/route.ts).

## 3. Gaps affecting integrity or merchant effort

| Finding | Evidence and consequence | Required decision |
|---|---|---|
| **Unit can change after movements exist** | Product PATCH accepts a new unit. StockMovement stores quantity but no unit snapshot; SaleItem does. Changing carton to piece can make old movements appear to be pieces. | Block unit edits after movement history, or require an audited conversion with old/new unit, ratio and physical recount. Never silently rescale. |
| **Tracking can be toggled without reconciliation** | PATCH accepts `trackInventory`. Sales decrement stock only while it is true. Sales made while false create no SALE movement; turning it on again can show a stale balance as current. | Require physical-count reconciliation or block toggling after movement history. Explain whether quantity is current, frozen or unknown. |
| **Listing-to-stock link is not exposed in seller CRUD** | Prisma has optional unique `BusinessProduct.listingId`, but current create/update schemas and routes do not set it. Code search found domain use and test fixtures, not a merchant-facing write path. | Before adding a control, define same-owner enforcement, listing/stock cardinality, variant mapping, price/availability authority and expiry/deletion behaviour. Never auto-link by name or SKU. |
| **Sale screen submits one line only** | API accepts up to 50 distinct product lines; UI sends one selected product. A multi-item basket must be split into multiple Sale records, increasing effort and distorting transaction counts. | Keep one simple form, but allow multiple lines in one atomic sale. Aggregate repeated quantities of the same item. |
| **Only restocking is exposed** | API supports RESTOCK, RETURN, ADJUSTMENT, DAMAGE and CORRECTION; UI exposes only RESTOCK. Merchants cannot record damage, returns or physical count variance on screen. | Add one clear “Adjust stock” action with reason/type and quantity direction. Keep every change as an immutable movement; require a note for exceptional corrections. |
| **Low-stock warning is screen-local** | The panel derives low-stock items and shows a banner only while open, with a positive threshold. The inspected path does not establish durable notification/push delivery. | Verify the screen warning first. If needed, reuse Notifications for one alert per low-stock episode; resolve on recovery and re-arm only after stock rises above threshold. No second engine. |
| **Void reason is fixed in the UI** | API accepts a reason, but the screen always sends the same generic text. The merchant cannot explain the actual error. | Capture a short reason, show the sale and explain that tracked stock will be restored. Test audit coverage. |

Relevant UI/API: [Sales & stock component](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/components/commerce/business-records-panel.tsx) · [product create](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/business-products/route.ts) · [product update](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/my/business-products/%5Bid%5D/route.ts) · [variant boundary](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/PRODUCT_VARIANTS.md).

## 4. Keep buyer confirmation honest

A confirmation request requires a completed sale linked to an enquiry with a reachable buyer destination. It creates a one-time token, stores only its digest and expires the link after seven days. The buyer can confirm receipt or dispute the seller's record.

This is buyer-reported receipt, **not payment verification**. Direct WhatsApp, phone and in-person sales can be recorded without a Mudaala enquiry; without a linked reachable buyer, they cannot use this confirmation flow.

## 5. Regression tests to add

The project checklist records existing API coverage for ownership, stock consistency, idempotency, oversell prevention, profit, voids, stock history and CSV export. Add explicit tests for:

| Test | Expected invariant |
|---|---|
| Change unit after movements | Blocked or audited conversion; old quantities retain meaning |
| Disable tracking, sell, re-enable | Blocked or requires physical reconciliation |
| Concurrent sales compete for last units | No oversell or partial transaction |
| Same idempotency key concurrently | One sale for same payload; conflict for different payload |
| Multi-line sale fails on later line | Entire transaction rolls back |
| Two concurrent voids | One void and one set of reversals |
| Void after later movements | Only original sale movements are reversed |
| Link another seller's listing | Denied; no cross-tenant relation |
| Low stock → recovery → low stock | One active alert per episode |
| CSV after adjustment and void | Sale status and movement evidence remain visible |

These tests do not replace a physical-phone journey.

## 6. Physical-phone acceptance run

The [Master Checklist](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/MASTER_CHECKLIST.md) still leaves the signed-in My Business phone run incomplete. Use a founder-controlled test shop and products; do not contact an unsuspecting buyer.

1. Create a test item with known unit, price, cost, opening quantity and threshold; reconcile the opening movement.
2. Restock; verify balance and history.
3. Record an in-person sale; verify Sale, SaleItem and decrement.
4. Attempt overselling; verify rejection and unchanged balance.
5. Once supported, record a multi-item sale and a return/damage/count correction.
6. Void a test sale; verify reason, reversal movements and retained history.
7. Test low-stock behaviour, CSV downloads, mobile layout, back navigation, error and retry states.
8. Reconcile opening stock + movements to the displayed balance and CSV.

Do not write production test records until the founder approves the test account, products and retention approach. Do not delete ledger evidence to make a test account look clean.

## 7. Order of work

1. **P0 — Reconcile production sales evidence.** The last production snapshot showed zero Sale and StockMovement rows, while earlier reports mentioned sales. Establish source and period first.
2. **P0 — Protect ledger meaning.** Resolve unit edits and tracking transitions.
3. **P0 — Complete the physical-phone acceptance run.**
4. **P1 — Complete merchant operations:** multi-line sales, adjustments/returns/damage, meaningful void reasons and low-stock lifecycle.
5. **P1 — Decide listing-to-stock mapping** only after variant semantics and same-owner rules are settled.
6. **P2 — Extend buyer confirmation only for reachable buyer relationships.** Never equate it with payment verification.

## 8. Scope guard

This is a review plan, not authorisation for migration or feature expansion. Respect the active reliability/database-privilege gates in the Master Checklist. No new POS, ERP, payment processor, notification engine or duplicate catalogue is recommended.

**The ledger is trustworthy only when its numbers keep the same meaning over time and merchants can record the real events that change them.**
