# Mudaala Business Operating System and Sell Wholesale Architecture

**Status:** Approved product direction; implementation specification  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Target platform:** Existing Mudaala application, Cloudflare Workers, PostgreSQL, Prisma and Supabase Storage  
**Product name:** **Sell Wholesale** (not Supplier Studio)

## 1. Product decision

Mudaala is one connected business workspace. A business can sell to consumers, buy stock from suppliers, and supply other retailers without creating separate accounts or signing in to separate applications.

- One person identity and one sign-in.
- One business identity per real business, with multiple people able to join it.
- Business capabilities determine which workflows are available.
- A trading relationship connects two businesses and grants only the specific commercial access agreed by both parties.
- "Supplier" and "retailer" describe a business's role in a particular trade relationship, not permanent account types.

The existing seller workspace remains the home. **Sell Wholesale** is an activity within that workspace.

## 2. Non-negotiable product principles

1. **Simple outside, powerful inside.** Do not reproduce an ERP dashboard or expose every operational setting at once.
2. **One login, no parallel supplier identity.** A person enters Sell Wholesale using their existing Mudaala session.
3. **One source of truth per business-owned record.** Do not duplicate products, stock, orders, customer records or notifications to support a new channel.
4. **Separate ownership from presentation.** A retail listing, wholesale offer and private catalogue entry can present the same business product differently without creating another physical stock identity.
5. **Explicit commercial consent.** Discovery is not a trading relationship; a connection is not credit; an enquiry is not an order; dispatch is not receipt; a seller-recorded payment is not verified payment.
6. **Deny by default.** Every protected read and write checks the actor, active business membership, capability, relationship, object ownership, state and permitted fields.
7. **Mobile-first and resilient.** Core actions must be clear on an ordinary phone and safe to retry after interrupted connectivity.
8. **Progressive disclosure.** Small shops see products, buyers, enquiries and simple orders. Warehouses, employee permissions, advanced pricing and integrations appear when needed.

## 3. Workspace information architecture

### Existing seller workspace

Keep the existing workspace and its established visual language. Introduce **Sell Wholesale** as a clear navigation destination:

- Desktop seller navigation: a **Sell Wholesale** item opens the existing wholesale/partnership experience.
- My Business dashboard: a visible **Sell Wholesale** action opens the same destination.
- Mobile: the action must remain reachable from My Business without increasing the five-item bottom navigation into an overcrowded six-item bar.
- Keep the existing view route compatible during rollout; the current `partnerships` view/hash may remain the route while the visible product label changes.

### Sell Wholesale areas

The destination initially brings together the existing supplier and retailer workflows:

| Area | Purpose |
|---|---|
| Your supply offer | Publish and manage products, wholesale prices, units, minimums and service area |
| Applications | Review retailer requests to access the offer |
| Retailer connections | Manage current and pending supplier relationships |
| Find suppliers | Let this same business source stock from other suppliers |

Do not create a new login, separate website, separate app, or mandatory business-mode switch.

### Home and navigation behaviour

The My Business home remains an action queue. Prioritize concrete work such as a retailer application awaiting review, a quote needing a response, an order needing confirmation, or stock needing attention. Do not add a wall of statistics.

## 4. Domain model: separate the concepts

The implementation must distinguish these concepts explicitly.

### Person
A human's existing Mudaala `User` account and authentication credentials.

### Business
The durable legal/trading entity that owns the shop, inventory, catalogues, orders, finance records, branches and staff relationships.

### Business membership
The relationship between a person and a business. One person may belong to multiple businesses; one business may have multiple people. Membership has status, role preset, permitted capabilities and (later) location scope.

### Business capability
A business can independently activate:
- `RETAIL_SELLING`: consumer-facing shop/listings.
- `WHOLESALE_BUYING`: source products from other suppliers.
- `WHOLESALE_SUPPLY`: sell wholesale to retailers.

Capabilities are additive. A business can activate any combination. A business does not become a different account when a capability is enabled.

### Trading relationship
A relationship between two business identities. It records direction, status, approved catalogue/offer access, negotiated terms, and effective dates. A connection does not create staff membership in the other business and never grants general tenant access.

A business can buy from and supply the same counterparty. Keep commercial terms for each direction separate.

### Business product and offer
The business-owned product/variant is the operational identity. Retail listings and wholesale offers are channel-specific presentations/terms that reference it. Wholesale price, minimum quantity, pack increment and retailer-specific price agreements belong to offers/agreements, not the physical product master.

### Trade transaction
A single canonical business-to-business transaction, visible to the buyer as a purchase and the supplier as a sale. It must not create two independently mutable orders that can drift apart.

## 5. Membership and permission design

Start with server-enforced role presets. The UI must not decide authorization.

| Role preset | Typical responsibilities |
|---|---|
| OWNER | Full business control, ownership transfer and privileged approvals |
| ADMIN | Business operations and staff management, excluding protected ownership/payment-destination changes without step-up |
| SALES | Retail listings, customer enquiries and supplier-side retailer enquiries/quotations |
| PURCHASING | Supplier discovery, purchase requests, quotes and purchase orders |
| INVENTORY | Products, stock counts, receipts and adjustments |
| FULFILMENT | Picking, packing, dispatch, delivery and proof of fulfilment |
| FINANCE | Invoices, payment records, costs and reconciliation |

The role preset maps to named capabilities in a server-side authorization module. Do not accept role names, business IDs, member IDs or permission sets from untrusted request bodies as authorization evidence.

Minimum capability checks include:
- `business.profile.read/update`
- `business.members.read/invite/update/revoke`
- `retail.catalogue.manage`
- `wholesale.offer.manage`
- `wholesale.retailers.read/manage`
- `wholesale.quote.create/respond/accept`
- `wholesale.order.create/read/update/cancel`
- `inventory.product.read/manage`
- `inventory.movement.create/read`
- `inventory.receipt.create`
- `fulfilment.dispatch/manage`
- `finance.invoice.read/manage`
- `finance.payment.record/reconcile`

Build owner and one-business/single-user compatibility first. Staff invitations and granular overrides follow after the membership foundation is proven. External retailer/supplier access is always a trading relationship, never an internal membership.

## 6. Product, catalogue and inventory ownership

Current relevant models include `Listing`, `BusinessProduct`, `SupplierCatalogueItem`, `WholesaleProgrammeProduct` and `StockMovement`.

Required direction:

- `BusinessProduct` is the existing candidate for the business-owned stock-keeping record (including SKU, unit, cost, selling defaults and tracked balance).
- `Listing` remains the consumer discovery/presentation record and can reference the relevant business product.
- `SupplierCatalogueItem` must transition from a duplicate descriptive product record into a wholesale offer/catalogue presentation linked to the business product where possible.
- Existing private supplier items that cannot be deterministically linked must remain intact and be linked manually; do not merge products on title or SKU alone.
- `WholesaleProgrammeProduct` remains a compatibility bridge during migration. New offer design must keep price, MOQ, pack increment, visibility and retailer-specific terms outside the underlying product identity.
- Stock changes are recorded through a tenant-scoped, idempotent inventory movement ledger. Any cached on-hand balance must reconcile to the ledger.
- Stock is owned by one business and optionally located at a branch/warehouse. It is not shared merely because another business can see an offer.
- Receiving increases the buyer's stock only when the buyer records actual receipt. Supplier dispatch alone never increases the buyer's on-hand quantity.
- A carton-to-piece conversion must be explicit and validated. Do not infer unit conversions from product names.

## 7. Wholesale commercial lifecycle

Support two entry paths that converge on one canonical trade transaction:

### Direct order
Retailer selects an available wholesale offer and submits a request. Supplier confirms availability, quantity and terms. Only then does it become a confirmed order.

### Negotiated order
Retailer enquiry/request for quotation -> versioned supplier quotation -> buyer acceptance -> confirmed order.

An accepted quotation is immutable as evidence of what was agreed. Revisions create a new version. Acceptance must be atomic and idempotent.

### Canonical transaction requirements

The future transaction model must support:
- buyer business and supplier business;
- stable line item snapshots (description, unit, conversion, quantity, currency, unit price, discounts and taxes where applicable);
- source offer/agreement and accepted quotation version;
- opening and reorder minimums;
- explicit commercial terms and expiry;
- idempotency keys and audit events;
- separate commercial, payment and fulfilment state;
- partial shipment and partial receipt;
- rejected quantities, shortages, damage, returns and backorders;
- private notes scoped to the relevant side;
- cancellation and amendment rules.

The buyer and supplier see two projections of the same trade record. Keep internal approval steps and notes private to each business.

### Independent state dimensions

Do not encode all order progress in one `status` field. At minimum model:
- commercial/order state (draft, submitted, awaiting supplier confirmation, confirmed, cancelled, closed);
- payment state (unpaid, partially paid, recorded paid, reconciled/refunded/disputed as supported);
- fulfilment state (unfulfilled, partially dispatched, dispatched, partially received, received, exception/return).

Only claim a payment is verified when an independent provider/bank confirmation exists. Initially, mobile-money and bank payment instructions may remain direct between the parties and Mudaala records must clearly mark self-reported versus reconciled evidence.

## 8. Notifications, enquiries and integration

Reuse existing Mudaala services wherever possible:
- existing Enquiry/conversation infrastructure for buyer/supplier communication, with explicit conversation types and participant checks;
- existing Notification and push-delivery system for actionable updates;
- existing product photo/storage pipeline for catalogue media;
- existing business analytics/event conventions for demand and performance;
- existing rate limiting and API helpers;
- existing audit logs and cron infrastructure for idempotent background work.

Do not create a second inbox, notification centre, media store, identity provider or analytics system.

External systems (ERPNext/Frappe, logistics, payment providers, accounting) are optional adapters. Mudaala remains the owner of identity, business relationships, customer-facing discovery and its own canonical transactions. No external ERP is required to launch the native experience.

## 9. Finance and all-round business scope

The long-term business workspace can cover:
- sales and customer enquiries;
- buying and supplier relationships;
- products, stock, locations and replenishment;
- wholesale and retail orders;
- fulfilment and returns;
- expenses, supplier invoices, customer invoices and receipts;
- cash/mobile-money/bank payment records and reconciliation;
- cost of goods, margin and cash-flow reporting;
- staff and business permissions;
- business insights and automation.

Do not label the platform a complete accounting system until chart of accounts, double-entry posting, tax rules, financial period controls, audit trail, reversals and reconciliation are designed and tested. Start with accurate operational finance records, then integrate or build accounting capabilities deliberately.

## 10. Safe implementation sequence

### Phase 0 — Baseline and architecture (this branch)
- document this domain model and the additive migration plan;
- preserve existing wholesale behaviour and business ownership;
- expose **Sell Wholesale** clearly in seller navigation and My Business;
- capture the baseline route/model/test inventory.

### Phase 1 — Business identity and membership foundation
- add Business, BusinessMembership and BusinessCapability additively;
- backfill existing merchant ownership into one Business per existing shop/business;
- keep legacy user ownership columns/queries operating while APIs migrate;
- introduce one server-side active-business/membership authorization helper;
- migrate a bounded set of low-risk read/write routes first;
- prove existing owners keep access and unrelated members/tenants are denied.

### Phase 2 — Product and inventory coherence
- introduce explicit mapping between BusinessProduct and existing listing/private supplier catalogue records;
- reconcile stock balances to movements;
- preserve retail and wholesale offer terms separately;
- add safe product-linking and unit-conversion workflows.

### Phase 3 — Supplier/retailer workflow
- refine the **Sell Wholesale** experience;
- add retailer-specific pricing and private offer access;
- reuse conversations and notifications;
- add quotation creation/versioning and acceptance.

### Phase 4 — Orders and fulfilment
- add the canonical B2B trade transaction and buyer/supplier projections;
- add purchase order, supplier sales-order view, dispatch and partial receiving;
- prove inventory ownership and idempotency under retry.

### Phase 5 — Operational finance
- add invoices, expense and payment records, reconciliation, returns and commercial reporting;
- keep external money movement direct/provider-backed as separately agreed.

### Phase 6 — Enterprise capabilities
- branches/warehouses, staff overrides, integrations, bulk imports, advanced analytics and automation.

## 11. Mandatory verification and release gates

Every phase follows Build -> Test -> Verify -> Improve. Establish a reproducible baseline and acceptance criteria before implementation.

Required tests:
- Existing account/profile/shop/listing compatibility.
- Existing wholesale application, private catalogue, conversation and partnership flows.
- Business A cannot read/write/export Business B records.
- A business's buyer-side relationship cannot grant supplier-side tenant membership.
- A staff member cannot elevate role, change ownership or change protected financial settings.
- Role and branch/location scope are enforced server-side.
- Public discovery never leaks private wholesale prices, contacts, quotes or notes.
- Duplicate requests/retries cannot create duplicate invitations, quotations, orders, receipts, payments or stock movements.
- A supplier dispatch does not mutate buyer inventory.
- Partial receipt increments only the quantity actually received.
- Legacy and new owner contexts resolve to the same business during migration.
- Rollback does not orphan records or make existing sessions/accounts unusable.
- Desktop and mobile entry points expose Sell Wholesale without overcrowding the navigation.

No production database migration or deployment occurs solely because this specification exists. Each implementation phase must include migration review, CI evidence, backup/restore consideration, deployment verification and a rollback path.

## 12. Definition of success

A single Mudaala business can use one sign-in to:
1. sell individual units to consumers;
2. find and buy cartons from a connected wholesaler;
3. receive those cartons into its own inventory;
4. sell those units to customers; and
5. supply another retailer using its own wholesale offer.

The workflow must preserve one business identity, correct stock ownership, private commercial terms and a simple mobile experience.
