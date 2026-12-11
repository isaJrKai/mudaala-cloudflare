# Mudaala Open-Source Patterns and Global South Research

**Research date:** 11 December 2026  
**Purpose:** Identify reusable commerce-system patterns without replacing Mudaala or copying a larger platform wholesale.

## 1. What to study in existing systems

### Medusa — business workflows around domain modules

- Code: https://github.com/medusajs/medusa
- Architecture: https://docs.medusajs.com/learn/introduction/architecture
- Commerce modules: https://docs.medusajs.com/learn/fundamentals/modules/commerce-modules

Medusa separates API routes, business workflows, domain modules and the data store. Its workflows compose product, inventory, cart and other modules while preserving consistency and rollback.

**Mudaala lesson:** keep a modular monolith, but make every interface use the same permission-checked domain operations. The existing \`listing-publisher\` and \`merchant-operations\` services are the right kind of foundation. Web, Telegram and future integrations should not each implement their own stock/sale rules.

Do not import Medusa or split Mudaala into services merely to copy its architecture.

### Saleor — one commerce backend with explicit channels

- Code: https://github.com/saleor/saleor
- Channels: https://docs.saleor.io/developer/channels/overview

Saleor channels let one backend serve distinct regions, brands and business models while controlling product visibility, variant availability, prices, taxes, promotions and order permissions by channel.

**Mudaala lesson:** distinguish a product identity from its retail listing, showroom presentation, wholesale offer and external-channel representation. They may refer to the same underlying commercial item, but must not silently share price, stock or visibility. Supplier catalogue data must remain private.

This is a pattern to study, not a request to build a channel framework now.

### ERPNext — inventory as a ledger

- Code: https://github.com/frappe/erpnext
- Stock Ledger: https://docs.frappe.io/erpnext/stock-ledger
- Item Price and units: https://docs.frappe.io/erpnext/item-price

ERPNext derives stock balances from incoming and outgoing business transactions such as purchase receipts, sales invoices, delivery notes, transfers and stock reconciliation. Prices can be attached to an item, unit of measure and buying/selling price list.

**Mudaala lesson:** every supported stock change should have a durable reason and traceable movement. A sale, receipt, return, damage event or correction should reconcile to the same product and unit. Piece, pack, carton, kilogram and sack must remain distinct unless the merchant defines a conversion.

Avoid importing a full ERP/accounting scope before merchants demonstrate a need.

### Open Food Network — local producer and hub operations

- Code: https://github.com/openfoodfoundation/openfoodnetwork
- Order cycles: https://guide.openfoodnetwork.org/basic-features/shopfront/order-cycle
- Multi-producer hubs: https://guide.openfoodnetwork.org/quick-start-guides/multi-producers-shop-hub-quick-setup-guide

Open Food Network connects independent producers, food hubs and local shops. Order cycles let a shop open and close a defined buying period; multi-producer hubs can aggregate orders and coordinate collection or delivery together.

**Mudaala lesson:** this is worth studying for groceries, food suppliers and local wholesale. Some merchants operate around market days, weekly collection or consolidated fulfilment rather than continuous parcel delivery. Do not generalise the model to every merchant category.

The repository is AGPL-licensed; direct code reuse requires a deliberate licence review. Studying the workflow does not require copying code.

## 2. What current regional evidence tells us

The design should reflect real merchant behaviour rather than assume that card checkout and parcel delivery are universal defaults.

- GSMA's 2026 State of the Industry report says mobile-money merchant-payment value reached **$155 billion in 2025**, growing about **42%**; East Africa accounted for roughly **three quarters of that growth**. Source: https://www.gsma.com/sotir/wp-content/plugins/plugin_gsma_sotir/reports/The-State-of-the-Industry-Report-2026_English.pdf
- A GSMA 2026 merchant-payments report notes that mobile-money account ownership does not automatically translate into merchant acceptance. Its 2024 data reports that **12% of Ugandan adults made a digital merchant payment at least once**, while cash remained dominant in many markets. Source: https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/gsma_resources/what-will-it-take-to-scale-merchant-payments-harnessing-the-digital-opportunity/
- The World Bank's 2026 E-GATE programme emphasises that digital market access requires more than onboarding: firms need good product listings, people who can handle enquiries, workable payment options and workable delivery arrangements. Source: https://www.worldbank.org/en/brief/2026/11/13/e-gate-in-west-africa-helping-small-businesses-access-digital-markets

**Implications for Mudaala:**
- Do not force every merchant into online checkout.
- Make mobile money, cash, in-person and direct merchant payment workflows understandable and verifiable.
- Treat enquiries and customer communication as core commercial operations.
- Model delivery, collection and fulfilment only where the merchant's real process requires it.
- Keep local units, languages, connectivity and informal-business practices in view.
- Do not treat East Africa, West Africa, India and Southeast Asia as one homogeneous market.

## 3. The connected system to aim for

The target is a small set of authoritative records with explicit relationships:

1. **Business identity:** one shop/business owner record today; a path to memberships and branches only when required.
2. **Product identity:** what the merchant actually sells or supplies.
3. **Offer and presentation:** how the product appears in retail Browse, a showroom, wholesale or an external channel.
4. **Commercial terms:** price, currency, unit, minimum quantity, buyer eligibility and validity.
5. **Availability and inventory:** distinguish public seller-reported availability from tracked physical stock.
6. **Commercial relationship:** buyer interest, enquiry, conversation, sale or accepted trade agreement.
7. **Evidence:** sale snapshots, stock movements, buyer confirmation and attribution.
8. **Intelligence:** derived views of demand, buyer relevance, merchant performance and operational problems.

Analytics projections may summarise these records, but must never become a second source of commercial truth.

## 4. Recommended order of work

### Stage 0 — prove current operations

Reconcile production database counts with merchant sales reporting, then run the full My Business workflow with a real merchant on a physical phone. Record failures and missing steps. Do not add new features before the current path works.

### Stage 1 — settle product and stock contracts

Decide which listings can map to a merchant stock item; how variants map to stock; how units and currencies behave; what happens when a listing is repriced, hidden or expired; and how stock corrections are audited. Validate the rules with real merchant examples before any migration.

### Stage 2 — connect buyer evidence to discovery

Define a minimal event contract for listing viewed, shop viewed, search submitted, item saved, shop followed, enquiry created and sale confirmed. Record only what is necessary. Distinguish views from impressions, clicks from enquiries and enquiries from completed purchases. Provide reset and privacy controls.

### Stage 3 — make notifications stateful

Create alerts from meaningful events and state changes. Repeated reminders should not pile up just because the calendar day changed. Expire or resolve alerts when the underlying condition disappears; provide channel/frequency controls; measure provider acceptance separately from device display and user opening.

### Stage 4 — connect wholesale to real trade

Only after suppliers and retailers use the current agreement workflow, consider purchase requests, confirmed quantities, delivery/receipt, shortages and reconciliation. Start with one real supplier-retailer pilot.

### Stage 5 — expand media and fulfilment selectively

Only revisit public stories/posts, broad feed activity, delivery orchestration or order management when a validated workflow needs them. Reuse the same business identity, media permissions and product records.

## 5. What not to copy or build yet

- Do not replace Mudaala with Medusa, Saleor or ERPNext.
- Do not build a full ERP or accounting suite for micro-merchants.
- Do not add a large event bus or data warehouse before event and ownership contracts are clear.
- Do not treat listing, product, variant, showroom item and supplier offer as interchangeable.
- Do not force every sale through Mudaala checkout.
- Do not add another product analytics vendor while the existing PostHog project is not instrumented.
- Do not turn Browse into a social-media feed.
- Do not claim marketplace-wide fairness until qualified impressions are measured.

## 6. How to know Mudaala is getting deeper

Measure operational truth, not feature count:

- Share of tracked-stock products with explicit public-offer mapping.
- Ledger balance versus physical merchant stock during reconciliation.
- Sales entered, buyer-confirmed sales and sales with known item cost.
- Enquiry-to-sale linkage, while clearly separating direct/off-platform trade.
- Search terms and zero-result demand, with safe aggregation.
- Qualified listing impressions by seller, not just page views.
- Buyer return and discovery patterns using privacy-safe events.
- Notification backlog age, repeated same-action reminders and outcomes.
- Supplier-retailer relationships that complete an actual trade cycle.

Each measure needs a definition, denominator, coverage and data-quality warning. More recorded activity is not automatically better commerce.

## Final recommendation

Deepen **product truth, merchant operations, buyer evidence and discovery relevance** before expanding Mudaala's surface area. Mature commerce systems are built from connected domain workflows and explicit records, not a longer list of screens.

The immediate engineering task is to reconcile production data and prove the merchant stock/sale workflow. Then decide the smallest set of product and buyer-signal contracts that make existing Mudaala systems cooperate reliably.