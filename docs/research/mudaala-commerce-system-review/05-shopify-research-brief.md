# 05 — Shopify Research Brief: Systems, Not Screens

## Why this brief exists

Mudaala wants to learn from Shopify's depth as a commerce system. The goal is not to copy Shopify's screens, pricing plans or feature catalogue. The goal is to understand how mature commerce infrastructure keeps business records, channels and workflows connected.

The current Mudaala system already has discovery, catalogue, sales/stock records, enquiries, wholesale relationships, merchant insights and external integrations. The next research should reveal which underlying system contracts make those capabilities dependable at scale.

## Research questions

### 1. Business identity and access

- How does Shopify represent a merchant organization separately from individual users?
- How are staff, roles, permissions and location scopes assigned?
- How does one business operate multiple storefronts, locations and sales channels without duplicating its identity?
- Which changes require owner approval or stronger authentication?

**Mudaala question:** what is the smallest first-class Business and Membership model that would support the next real merchant need without importing unnecessary ERP complexity?

### 2. Product identity and inventory

- What is Shopify's canonical product/variant model?
- How do product variants, inventory items, locations and available quantities relate?
- How do sales channels present the same product without creating separate stock identities?
- How are inventory adjustments, reservations, transfers and corrections represented?
- How are stale or conflicting availability states handled?

**Mudaala question:** can one business-owned product support a public listing, showroom presentation, supplier offer and wholesale terms while retaining one operational identity?

### 3. Orders and transaction lifecycle

- How are carts, draft orders, confirmed orders, fulfilment orders, shipments, returns and refunds represented?
- Which states are independent (commercial, payment and fulfilment)?
- How are partial fulfilments and partial returns handled?
- How are retries, idempotency and immutable transaction snapshots handled?
- Which actions create financial records and which merely record external payment evidence?

**Mudaala question:** what transaction capability is justified by observed Uganda merchant workflows, given Mudaala currently lets buyers pay merchants directly?

### 4. Channels and integrations

- How do Shopify's online store, POS, marketplaces, APIs and partner apps share common records?
- What are the source-of-truth and synchronization rules?
- How are webhooks versioned, retried, deduplicated and recovered?
- How does Shopify expose extensions without permitting arbitrary mutation of core commerce state?

**Mudaala question:** how should web, Telegram, future WhatsApp, NFC/QR and external services call the same Mudaala domain operations?

### 5. Analytics and operational intelligence

- How does Shopify distinguish impressions, visits, conversion, orders and revenue?
- How does it connect customer activity to merchant decisions without conflating clicks with sales?
- What data is real-time, aggregated or delayed?
- How are attribution windows, duplicate events and refunds reflected?
- How are buyer personalization, merchant trust and paid promotion kept distinct?

**Mudaala question:** which small set of trustworthy business events would improve Mudaala's existing insights and discovery?

### 6. Extensibility and reliability

- Which capabilities are core platform primitives and which are extensions?
- How are migrations, API versioning, webhook delivery, rate limits and retries handled?
- How does the platform protect tenant boundaries?
- How do merchants export, recover and migrate their data?
- Which operational controls are visible to merchants and which remain internal?

**Mudaala question:** what should stay inside a modular Mudaala core, and what should be an external provider adapter?

## How to evaluate a Shopify answer

For every concept Shopify AI explains, request:

1. The business problem it solves.
2. The underlying entities and their ownership.
3. The state transitions and invariants.
4. The APIs, events or integration contracts involved.
5. Failure, retry and reconciliation behaviour.
6. The smallest version that would be useful to a small Ugandan merchant.
7. What should explicitly remain out of scope for Mudaala.

Do not accept a feature name or marketing description as an architecture answer. Ask for the actual lifecycle and data relationships.

## Mudaala's constraints to preserve

- One connected commerce system; do not create parallel identities, catalogues, stock ledgers, inboxes or analytics stores.
- Simple merchant experience with progressively disclosed complexity.
- Guest-friendly buyer discovery.
- Buyer pays merchant directly under the current model; do not imply Mudaala processes payments.
- Privacy-respecting demand and behaviour aggregates.
- Product relevance, merchant trust, popularity and sponsored placement remain distinct.
- Reuse existing domain services across channels.
- Modular monolith first; separate services only when measured scale or isolation justifies it.
- Evidence before automation. AI may assist but must not become authority for stock, price, payment, ownership, verification or consent.

## Desired research output

A comparison of Shopify's underlying commerce system against Mudaala's current system, with:

- Concepts Mudaala already has and should deepen.
- Concepts Mudaala lacks but may genuinely need.
- Concepts Mudaala should not build.
- A proposed canonical business/product/transaction model.
- Migration and compatibility risks.
- A staged research and implementation sequence.

The outcome should be a deeper Mudaala system, not a larger feature list.
