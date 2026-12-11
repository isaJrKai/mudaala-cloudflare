# 03 — Architectural Depth Findings

These findings are derived from a read-only review of the repository, schema, selected workflows and existing architecture audits. They are priorities for investigation, not authorization to make migrations.

## Finding 1 — Business identity is owner-centric

**Current evidence:** `BusinessProfile.userId` is unique and most operational records such as listings, business products, sales, stock movements and supplier programmes are associated directly with a `User`.

**Consequence:** the current model works for an owner-operated shop, but a business with multiple employees, branches or independently scoped responsibilities is harder to represent cleanly.

**Deeper direction:** decide whether a first-class Business identity, BusinessMembership, business capabilities and branch/location scope are necessary. Keep the existing owner experience compatible. Do not add staff roles simply because an enterprise platform has them; first establish real operating demand.

Source: `docs/commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md`.

## Finding 2 — Product identity and channel presentations are fragmented

The schema currently has distinct `Listing`, `BusinessProduct`, `ShowroomItem`, `SupplierCatalogueItem`, `WholesaleProgrammeProduct` and `ListingVariant` records.

- `BusinessProduct.listingId` is optional.
- Showroom items are separate records and the showroom API says they do not feed Browse, saved searches or ordinary offer counts.
- Supplier catalogue items are separate records.
- Wholesale programme products can refer to a public listing or supplier catalogue item.
- Public listing availability is an independent seller assertion.

**Consequence:** there is no demonstrated universal product identity that guarantees all channels refer to the same operational item, availability and price facts.

**Deeper direction:** define a canonical business-owned product/variant and treat retail listing, showroom presentation and wholesale offer as channel-specific representations. Map current records before deciding whether to link, migrate or preserve them. Never merge products based only on matching names or SKU text.

Source: `docs/product/MUDAALA_CAPABILITY_OWNERSHIP_MAP.md` and `docs/commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md`.

## Finding 3 — Operational stock and public availability are not the same truth

`BusinessProduct.stockOnHand` is maintained by stock movement and sale operations. `Listing.availabilityStatus` is updated separately and is explicitly described in code as an independent seller assertion.

**Consequence:** stock changes do not automatically guarantee public listing availability is synchronized. A seller can maintain operational stock and still need to update a separate customer-facing state.

**Deeper direction:** decide which stock types are tracked, how variant stock rolls up, whether availability can be derived, and what happens for made-to-order or untracked products. Define stale-data handling and seller overrides. Keep units and quantity precision explicit.

## Finding 4 — Buyer data exists, but the complete learning loop is not connected

Current buyer signals include saved searches, saved products, shop follows, category interests and aggregate engagement. Discovery ranking uses listing relevance, freshness, interactions and locality. The recommendation design describes separate buyer-personalization and merchant/product-evaluation loops.

**Consequence:** the repository contains useful inputs, but there is not enough evidence that they operate as one end-to-end buyer preference and discovery system. Some buyer interests are explicit but do not flow into every relevant recommendation surface. Exposure measurement is also not fully wired into the ranking path.

**Deeper direction:** create a small, explainable buyer preference contract and connect only signals with a clear purpose. Add impression and outcome measurement only where it changes a decision. Keep recommendations, merchant trust, popularity and paid placement separate. Do not optimize for time spent alone.

Source: `docs/architecture/MUDAALA_RECOMMENDATION_AND_PERSONALISATION_ENGINE.md`.

## Finding 5 — Commercial evidence stops before a complete order lifecycle

Current code has enquiries, conversations, seller-recorded sales, stock movements, buyer confirmation and affiliate conversion evidence.

**Consequence:** Mudaala can measure parts of a commercial journey, but it cannot currently claim to be the complete source of truth for order acceptance, dispatch, delivery, returns, payment reconciliation and settlement.

**Deeper direction:** identify which missing states merchants truly need. A future transaction should separate commercial state, payment state and fulfilment state. Do not treat a seller-reported payment as independently verified. Preserve the existing direct-to-merchant payment model unless a deliberate product/economic decision changes it.

## Finding 6 — Wholesale relationships are deeper than wholesale execution

Supplier discovery, applications, conditional approval, product access, accepted terms snapshots and communication exist. A full canonical wholesale order and receipt lifecycle is described in the Business Operating System design, not established by the inspected implementation.

**Deeper direction:** measure real wholesale relationship activity first. If repeated trading is happening, prioritize one shared transaction record visible as a purchase to the retailer and a sale to the supplier. Do not create two independently editable copies.

## Finding 7 — Intelligence lacks one approved evidence/event contract

There are daily analytics aggregates, search-demand aggregates, merchant growth events, notification state and affiliate lifecycle events. The Commerce Intelligence architecture describes a versioned event envelope and transactional outbox as proposed foundations. The database audit says these are not yet a complete general event system.

**Consequence:** systems can depend on different representations or emit side effects at different points. Not every domain transition has a common, traceable event contract.

**Deeper direction:** begin with a small set of canonical events and transactional outbox only where durable cross-system delivery is needed. Events must have an owner, schema version, event time, recording time, tenant scope, purpose, dedupe identity and trace/correlation ID. Events are evidence of a transition, not alternative authority for the source record.

## Finding 8 — Media has multiple publication paths with different guarantees

The regular upload path includes server-side validation and moderation. The listing photo sanitizer also accepts external HTTP(S) URLs, and the showroom API accepts external photo URLs. The documented media/advertising foundation is dormant and public publishing is gated.

**Consequence:** not all image paths demonstrate the same asset ownership, moderation, lifecycle and deletion guarantees.

**Deeper direction:** define one media asset lifecycle covering upload intent, owner, quarantine, inspection, moderation, approval, publication, visibility, expiry and deletion. Decide whether external URLs are forbidden, imported into quarantine or subject to a separate review path. Do not activate public stories/video until the lifecycle is coherent.

## Finding 9 — Trust and audit controls need operational proof

A migration creates append-only AuditLog protections and a pseudonymous actor reference. However, the database audit found application audit writes concentrated in moderation workflows; not all sensitive mutations (catalogue, stock, sales, integration linking and ownership changes) have demonstrated complete audit coverage.

The repository also records open issues around external media moderation bypass, guest reporter IP retention and production database catalogue verification.

**Deeper direction:** build a mutation-to-audit coverage matrix and verify retention, anonymization, actor provenance and review/appeal paths. Do not label the whole system independently audited or fully immutable based on one migration.

## Finding 10 — Operational recovery remains part of system depth

The backup runbook explicitly says a database export alone is not full recovery: Supabase Auth and Storage object bytes require separate recovery paths. Its completion checklist remains open for encrypted export, off-site copy, isolated restore and object verification.

**Deeper direction:** finish a controlled, documented recovery drill before increasing dependence on more data, media or business-critical workflows.

## Cross-cutting conclusion

The main weakness is not lack of features. It is the number of places where one commercial fact must be repeated, interpreted or manually kept in sync.

The highest-leverage improvements are canonical identity, canonical product, consistent availability, explicit transaction lifecycle and trustworthy evidence flow.
