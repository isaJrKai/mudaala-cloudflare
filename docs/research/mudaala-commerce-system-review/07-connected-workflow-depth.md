# Mudaala Connected Workflow Depth

**Audit date:** 11 December 2026  
**Related evidence:** [Production snapshot and system state](./06-production-depth-findings.md)  
**Purpose:** Turn the code and production evidence into a ranked system-improvement agenda. This is not a feature specification or migration approval.

## 1. Core assessment

Mudaala's strongest opportunity is to preserve continuity across a commercial relationship:

**merchant supply → product/offer → discovery → buyer interest → conversation → sale/trade → evidence → better decisions.**

Several individual parts already exist. Depth means making their relationships explicit, reliable and useful—not adding a second version of the same capability.

## 2. The five connected workflows to deepen

### A. Product identity → public offer → stock → sale

**Existing strength:** Listing publication is owner-scoped and validated. BusinessProduct and StockMovement establish a private stock ledger. The shared sale service writes Sale, SaleItem and StockMovement transactionally, checks stock, stores historical line snapshots and supports idempotency.

**Break in continuity:** A public Listing is not the stock ledger. BusinessProduct can optionally link to one Listing. ListingVariant tracks its own availability/stock fields but does not reserve or decrement BusinessProduct stock. A public variant enquiry stores a snapshot, but the variant path does not create an order or connect the variant to the stock ledger.

**Depth decision:** Define a product identity separately from commercial offers and presentations. Link them explicitly when the merchant intends them to represent the same stock item. For each link, record unit, currency, price authority, availability source and conflict rules.

Do not:
- infer conversions between piece, pack, carton, kilogram or sack;
- decrement stock when someone merely views or enquires;
- let a supplier's private catalogue leak into retail discovery;
- overwrite historical SaleItem snapshots when products are edited.

**Done means:** one real merchant can create an item, enter opening stock, link an appropriate public offer, sell a quantity, see stock reduce, restock, void/reverse correctly and reconcile the ledger to physical stock. Variant handling must either use this same ledger or be explicitly unavailable for tracked stock.

### B. Buyer signals → relevant discovery → return visit

**Existing strength:** Mudaala records daily listing/shop engagement, search-term aggregates, follows, saved products, saved searches and category interests.

**Break in continuity:** the live unqualified Browse ranker is not passed the signed-in buyer's saved/followed interests. It is not passed location into the ranking context. It accepts exposure data but the caller supplies none. It ranks within a page-sized candidate window, not the whole eligible catalogue. No qualified impression ledger exists.

**Depth decision:** Define the meaning and reliability of each signal before using it:
- search = stated need;
- save = deliberate future interest;
- follow = interest in a shop's future activity;
- view = exposure to a detail page, not proof of interest;
- enquiry = explicit commercial intent;
- sale = seller-recorded transaction;
- buyer confirmation = stronger transaction evidence, still not payment verification.

Use strong signals to reduce search effort and present relevant merchants. Provide a way to reset or correct buyer preferences. Do not turn every buyer interaction into a notification.

**Done means:** impression definitions and deduplication are measurable; followed shops and saved interests affect relevant discovery; the ranker can explain why a product appears; tests prove relevance and new-shop opportunity without claiming equal exposure unless actual exposure is measured.

### C. Buyer enquiry → conversation → completed sale

**Existing strength:** Enquiries and Conversations are established. Sales can be explicitly linked to an enquiry. Conversion and repeat-purchase aggregates are designed to avoid exposing buyer identity keys.

**Break in continuity:** The live database currently has five enquiries but no recorded sales or buyer-confirmation requests. Direct WhatsApp, phone and walk-in transactions may happen outside Mudaala and should not be mistaken for platform-tracked conversions. The system does not yet provide a full canonical order, fulfilment, return and payment-reconciliation lifecycle.

**Depth decision:** First ensure that merchants can record the transactions that already happen, including cash, mobile money, WhatsApp, phone and in-person sales. Preserve the channel and attribution. Do not build Mudaala checkout just to make every sale appear inside the app.

**Done means:** a real enquiry can be resolved or linked to a sale; the sale has correct immutable line and cost snapshots; buyer confirmation status is visible without claiming payment verification; direct/off-platform sales remain clearly labelled as such.

### D. Supplier connection → actual trade

**Existing strength:** Supplier programmes, private catalogues, retailer applications, terms acceptance and conversations provide a relationship foundation.

**Break in continuity:** The production snapshot has no programmes, supplier catalogue items, retailer applications or partnerships. There is no demonstrated wholesale purchase/receipt cycle.

**Depth decision:** Do not build purchase orders and fulfilment infrastructure on the assumption that the current partnership workflow is adopted. Run one real supplier-retailer pilot. Record the commercial terms and operational exceptions merchants actually need: pack/unit, minimum quantity, price validity, partial supply, receipt, shortage, returns and payment arrangements.

**Done means:** one real retailer can discover a supplier, accept terms, place/confirm a trade request, receive goods and reconcile differences with both parties' evidence.

### E. Business event → useful notification → measurable outcome

**Existing strength:** Growth Coach uses merchant state and durable MerchantGrowthEvents. The scheduler supports daily caps, fixed quiet hours, dedupe keys, snoozing and bounded push retries.

**Break in continuity:** 1,742 notifications are unread and older than seven days. Same unresolved daily recommendations can recur on subsequent days. Push-provider acceptance is not display/open evidence; current preference and quiet-hour controls are limited.

**Depth decision:** Treat notifications as stateful work items, not messages to maximise app opens:
- create an alert when a meaningful condition first appears;
- attach it to the underlying business event or state;
- complete or expire it when the condition is resolved;
- consolidate repeat reminders;
- let users control channels and cadence;
- distinguish in-app creation, provider acceptance, device display and user action.

**Done means:** unread age falls; stale alerts do not recur without a reason; notification preference and quiet-hour tests pass; push outcomes are measured honestly.

## 3. Priority sequence

| Order | Work | Why now |
|---|---|---|
| P0 | Reconcile production sales/stock data and physically test My Business | The current database and actual merchant operating story must agree |
| P1 | Define product/offer/variant/stock/currency contracts | Prevent contradictory prices and availability across surfaces |
| P1 | Make buyer signals and discovery a measured loop | Existing relationships are recorded but not fully used by Browse |
| P1 | Repair notification lifecycle | The unread backlog is direct evidence of low signal quality |
| P1 | Confirm search telemetry reaches production | The privacy-safe pipeline exists but currently has no data |
| P2 | Pilot one supplier-retailer trade cycle | Validate real need before building wholesale execution |
| P2 | Revisit public media publishing | Only after ownership, moderation and media lifecycle are proven |

## 4. Code/documentation drift to resolve

The commercial-state contract says discovery retains the full eligible candidate set. Current \`searchListings\` fetches a page-sized candidate window before ranking. The written claim and implementation must be reconciled.

The discovery ranking module has fields for measured exposure and new-shop signals; the production call site does not currently supply them. The presence of a score component is not proof that the capability is live.

The product-variant document correctly states that variant stock does not connect to the existing inventory/sales ledger. Preserve that limitation until the mapping is designed and tested.

## 5. Acceptance evidence required before declaring a system deeper

For each change, require:
1. A clear invariant and authoritative source of truth.
2. A real merchant or buyer workflow that previously failed or was incomplete.
3. Tests for ownership, cross-shop denial, retries, duplicates and rollback where relevant.
4. Production data showing the new relationship is actually used.
5. A measurable outcome with a clear denominator and limits.
6. Documentation that matches the deployed code.

No migration should be designed from model names alone. Inspect every writer, reader, scheduled job, API adapter and historical value before changing schema.

## 6. Deliberate exclusions for now

Do not start a social network, full ERP, full accounting system, Mudaala-managed payments, universal delivery orchestration, microservice split or new analytics platform. Do not increase the number of Growth Coach alerts. Deepen the current product, stock, buyer, sale and notification systems first.

**The system becomes deeper when the same commercial facts can be trusted across more of the merchant's and buyer's real workflows.**