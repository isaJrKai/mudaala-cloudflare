# Mudaala Open-Source Patterns and Global South Research

**Research date:** 11 December 2026  
**Purpose:** Identify useful commerce-system patterns without replacing Mudaala or copying a larger platform wholesale.

## 1. Codebases worth studying

### Medusa — workflows around domain modules

- Code: https://github.com/medusajs/medusa
- Architecture: https://docs.medusajs.com/learn/introduction/architecture
- Modules: https://docs.medusajs.com/learn/fundamentals/modules/commerce-modules

Medusa separates API routes, business workflows, domain modules and the data store. Workflows compose product, inventory, cart and other modules while preserving consistency and rollback.

**Mudaala lesson:** keep a modular monolith, but make every interface use the same permission-checked domain operations. Existing \`listing-publisher\` and \`merchant-operations\` services are the right kind of foundation. Web, Telegram and future integrations should not each implement their own stock/sale rules.

Do not import Medusa or split Mudaala into services just to copy its architecture.

### Saleor — one backend, explicit channels

- Code: https://github.com/saleor/saleor
- Channels: https://docs.saleor.io/developer/channels/overview

Saleor channels serve distinct regions, brands and business models while controlling product visibility, variant availability, prices, taxes, promotions and order permissions.

**Mudaala lesson:** distinguish a product identity from its retail listing, showroom presentation, wholesale offer and external-channel representation. They may refer to the same item, but must not silently share price, stock or visibility. Supplier catalogue data stays private.

### ERPNext — inventory as a ledger

- Code: https://github.com/frappe/erpnext
- Stock Ledger: https://docs.frappe.io/erpnext/stock-ledger
- Item Price and units: https://docs.frappe.io/erpnext/item-price

ERPNext derives stock from business transactions such as purchase receipts, sales invoices, delivery notes, transfers and stock reconciliation. Prices can be attached to an item, unit and buying/selling price list.

**Mudaala lesson:** every stock change needs a durable reason and traceable movement. A sale, receipt, return, damage or correction should reconcile to the same product and unit. Piece, pack, carton, kilogram and sack stay distinct unless a merchant defines a conversion.

Avoid importing a full ERP/accounting scope before merchants demonstrate a need.

### Open Food Network — local producer and hub operations

- Code: https://github.com/openfoodfoundation/openfoodnetwork
- Order cycles: https://guide.openfoodnetwork.org/basic-features/shopfront/order-cycle
- Multi-producer hubs: https://guide.openfoodnetwork.org/quick-start-guides/multi-producers-shop-hub-quick-setup-guide

Open Food Network connects independent producers, food hubs and local shops. Order cycles open and close defined buying periods; hubs can aggregate orders and coordinate collection or delivery.

**Mudaala lesson:** study this for groceries, food suppliers and local wholesale. Some merchants operate around market days, weekly collection or consolidated fulfilment rather than parcel delivery. Do not generalise it to every category.

The repository is AGPL-licensed; direct code reuse requires a licence review. Studying the workflow does not require copying code.

## 2. Global South evidence

Design should reflect real merchant behaviour, not assume card checkout and parcel delivery are universal defaults.

- GSMA's 2026 State of the Industry report says mobile-money merchant-payment value reached **$155 billion in 2025**, growing about **42%**; East Africa accounted for roughly **three quarters of that growth**. Source: https://www.gsma.com/sotir/wp-content/plugins/plugin_gsma_sotir/reports/The-State-of-the-Industry-Report-2026_English.pdf
- A GSMA 2026 merchant-payments report says mobile-money account ownership does not automatically translate into merchant acceptance. Its 2024 data reports **12% of Ugandan adults made a digital merchant payment at least once**. Source: https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/gsma_resources/what-will-it-take-to-scale-merchant-payments-harnessing-the-digital-opportunity/
- The World Bank's 2026 E-GATE programme emphasises that digital market access needs good listings, people who handle enquiries, workable payments and workable delivery—not onboarding alone. Source: https://www.worldbank.org/en/brief/2026/11/13/e-gate-in-west-africa-helping-small-businesses-access-digital-markets

**Implications:** do not force every merchant into online checkout. Make mobile money, cash, in-person and direct merchant payment workflows understandable and verifiable. Treat enquiries and communication as core operations. Model delivery and collection where the merchant's real process requires it. Do not treat East Africa, West Africa, India and Southeast Asia as one market.

## 3. The connected system to aim for

Build around a small set of authoritative records:

1. **Business identity** — one shop/business owner record today; memberships and branches only when required.
2. **Product identity** — what the merchant sells or supplies.
3. **Offer/presentation** — retail Browse, showroom, wholesale or external channel.
4. **Commercial terms** — price, currency, unit, minimum quantity, eligibility and validity.
5. **Availability/inventory** — distinguish public seller-reported availability from tracked physical stock.
6. **Commercial relationship** — interest, enquiry, conversation, sale or accepted trade.
7. **Evidence** — sale snapshots, stock movements, buyer confirmation and attribution.
8. **Intelligence** — derived demand, relevance, merchant performance and operational signals.

Analytics may summarise these records, but must not become a second source of commercial truth.

## 4. Recommended order of work

### Stage 0 — prove current operations

Reconcile database counts with merchant sales reporting, then run My Business with a real merchant on a physical phone. Record failures before adding features.

### Stage 1 — settle product and stock contracts

Decide which listings map to stock items; how variants map to stock; how units/currencies behave; what happens when offers are repriced, hidden or expired; and how corrections are audited. Validate examples before migration.

### Stage 2 — connect buyer evidence to discovery

Define a minimal contract for listing/shop views, search, save, follow, enquiry and sale confirmation. Record only what is necessary. Distinguish views from impressions, clicks from enquiries and enquiries from completed purchases. Provide privacy/reset controls.

### Stage 3 — make notifications stateful

Create alerts from meaningful events. Repeated reminders should not pile up because the calendar day changed. Resolve/expire alerts when the condition disappears; provide channel/frequency controls; separate provider acceptance from device display and opening.

### Stage 4 — connect wholesale to real trade

After real suppliers/retailers use the current agreement workflow, consider purchase requests, confirmed quantities, delivery/receipt, shortages and reconciliation. Start with one pilot.

### Stage 5 — expand media and fulfilment selectively

Revisit stories/posts, broad feed activity, delivery orchestration or order management only when a validated workflow needs them. Reuse existing identity, permissions and product records.

## 5. What not to build yet

- Do not replace Mudaala with Medusa, Saleor or ERPNext.
- Do not build a full ERP or accounting suite for micro-merchants.
- Do not add a large event bus or warehouse before event/ownership contracts are clear.
- Do not treat listings, products, variants, showrooms and supplier offers as interchangeable.
- Do not force every sale through Mudaala checkout.
- Do not add another analytics vendor while PostHog is not instrumented.
- Do not turn Browse into a social feed.
- Do not claim marketplace-wide fairness until impressions are measured.

## 6. How to know Mudaala is getting deeper

Measure operational truth:
- Tracked-stock products with explicit public-offer mapping.
- Ledger balance versus physical merchant stock.
- Sales entered, buyer-confirmed sales and sales with known cost.
- Enquiry-to-sale linkage, separating direct/off-platform trade.
- Search and zero-result demand with safe aggregation.
- Qualified listing impressions by seller, not only page views.
- Buyer return/discovery patterns using privacy-safe events.
- Notification backlog age and repeat-reminder frequency.
- Supplier-retailer relationships completing a real trade cycle.

Each measure needs a definition, denominator, coverage and data-quality warning. More activity is not automatically better commerce.

## Final recommendation

Deepen **product truth, merchant operations, buyer evidence and discovery relevance** before expanding Mudaala's surface area. Mature commerce systems are built from connected workflows and explicit records, not a longer list of screens.

First reconcile production data and prove the stock/sale workflow. Then define the smallest product and buyer-signal contracts that make existing systems cooperate reliably.