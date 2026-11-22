# Mudaala × Hermes — Connection Route Blueprint

**Status:** Design-only route contract. These are proposed integration seams, not implemented or deployed endpoints.
**Parent plan:** [HERMES_MUDAALA_INTEGRATION.md](./HERMES_MUDAALA_INTEGRATION.md)
**Release rule:** The repository execution freeze remains in force. This blueprint authorises no service code, schema change, secret, migration, feature flag or deployment.

## 1. Routing principle

All channels enter through Mudaala identity and policy. Hermes receives a task with a verified actor and bounded context; it does not become a parallel API, database client or source of truth.

```text
 Web app ─────────────┐
 Telegram webhook ───┤
 Future channels ────┘
          |
          v
 Mudaala channel adapters
 verify webhook/session, resolve linked user
          |
          v
 Task intake + policy
 resolve business, role, consent, mandate, idempotency
          |
          v
 Mudaala Hermes control plane
 classify → plan → budget → execute → receipt
          |
          v
 Isolated Nous runtime (replaceable)
          |
          v
 Mudaala capability gateway (MCP / internal service)
          |
          v
 Existing domain services and policies
          |
          v
 Postgres + transactional outbox
          |
          v
 Event dispatcher → Hermes task continuation
          |
          v
 Existing notification / Telegram / web surfaces
```

The model may select among tools already allowed for the task. It may not select a tenant, user, business, role, authority level, or mandate. Those values are bound by the trusted application before the model runs.

## 2. Ingress routes — proposed application seams

These names are a target contract, not a claim that routes currently exist.

| Route | Caller | Responsibility | Must not do |
|---|---|---|---|
| `POST /api/hermes/tasks` | Authenticated web app | Accept an intent, resolve active business context, create idempotent task and return task ID/status | Execute a long model run inside the commerce request |
| `GET /api/hermes/tasks/:taskId` | Task owner / authorised participant | Return status, next action, result summary and outstanding approval | Expose another tenant's task or hidden reasoning |
| `POST /api/hermes/tasks/:taskId/approvals` | Verified task owner / authorised actor | Confirm one exact prepared action/version and its displayed consequences | Turn one approval into blanket standing authority |
| `POST /api/hermes/tasks/:taskId/cancel` | Task owner / authorised operator | Cancel work that is not already externally committed; otherwise open a resolution path | Pretend sent messages, accepted quotes or payments can be rolled back |
| `POST /api/hermes/mandates` | Verified business owner | Create a scoped, expiring, revocable standing mandate after clear review | Let an agent create or enlarge its own mandate |
| `GET /api/hermes/mandates/current` | Business owner / authorised manager | Show active scope, limits, expiry and pause state | Expose credentials or internal runtime configuration |
| `POST /api/hermes/mandates/:id/revoke` | Business owner / authorised operator | Revoke authority and stop future in-scope actions | Erase audit evidence or silently cancel an existing commitment |

Web routes must use the existing Mudaala session and business-membership checks. Telegram must not call these routes with a user ID supplied in message text; it must resolve the authenticated Telegram account through the existing link and consent records.

## 3. Channel adapters

### Web application

The web app submits a user intent and current screen context (for example, inventory or supplier partnerships). The server independently resolves the signed-in actor, selected business, role and permissions. Screen context is a hint, never proof of access.

### Telegram

Keep `src/app/api/telegram/webhook/route.ts` as the Telegram ingress and retain existing deterministic commands as a working fallback. After webhook verification and Telegram-to-Mudaala account linking, an adapter may submit an intent to the same task-intake service used by web. Reuse existing merchant preferences, enquiry records, contact consent and message delivery. Do not create a second merchant identity, conversation ledger, catalogue, or authorisation system.

The Telegram adapter must distinguish:
- ordinary conversational help;
- a read-only task;
- a draft/prepared action;
- a request that requires an exact confirmation;
- a task that is outside the actor's role or mandate.

A Telegram message such as “yes” is insufficient unless it is bound to a specific pending task, action digest/version, actor and unexpired confirmation challenge.

## 4. Capability routes — Mudaala-owned tools

The MCP server is a transport adapter over application services, not a new business logic layer. The following logical tools should be implemented in small groups. Each must resolve actor/business from a short-lived task capability and re-check current permissions at execution time.

| Capability group | Logical tools | Existing authority to reuse |
|---|---|---|
| Shop context | `get_my_shop_snapshot`, `get_my_products` | Existing profile, listing and owner-scoped product services |
| Stock and sales | `get_my_stock_position`, `get_my_sales_summary`, `record_received_stock` | BusinessProduct, StockMovement, Sale and existing stock/sales services |
| Public discovery | `search_public_products`, `get_public_seller_summary` | `src/lib/listings.ts`, existing public visibility and ranking filters |
| Superconnector | `find_commercial_matches`, `prepare_introduction`, `send_authorised_introduction`, `record_connection_outcome` | Existing/approved partnership, enquiry, referral and contact-consent services; do not invent a second relationship graph |
| Supplier network | `find_my_eligible_suppliers`, `get_supplier_terms` | WholesalePartnership, accepted terms snapshot, SupplierCatalogueItem and eligibility rules |
| Restock workflow | `prepare_restock_request`, `submit_restock_request`, `get_restock_request`, `prepare_supplier_quote`, `submit_supplier_quote`, `accept_supplier_quote` | New structured B2B request/quote domain service; explicitly separate from consumer `CommerceOrder` |
| Growth and insights | `get_growth_recommendation`, `get_business_insights`, `complete_growth_action` | Existing Growth Coach, analytics and growth-event services |
| Enquiries | `get_my_enquiries`, `prepare_enquiry_reply`, `send_enquiry_reply` | Participant-scoped Enquiry/EnquiryMessage and consent-aware communication services |
| Notifications | `create_task_notification`, `get_task_notifications`, `update_notification_lifecycle` | Existing Notification, push delivery and lifecycle APIs |
| Network signals | `get_aggregated_demand_signals`, `get_supplier_coverage_gaps` | Privacy-reviewed aggregate analytics only; no individual buyer searches, competitor ledgers or confidential negotiations |

Superconnector entries above describe the intended orchestration seam. Before implementation, map each operation to the current production code and data model. If no authoritative service exists, create and review one rather than allowing the agent to write directly to tables.

### Required tool response envelope

Every tool should return a typed result with:
- `status`: `completed`, `prepared`, `awaiting_approval`, `rejected`, `pending`, `not_found`, or `unknown_outcome`;
- `task_id`, `business_id` and `actor_id` as server-derived correlation fields, never model-selected authority;
- `resource_type`, `resource_id` and immutable `version` where applicable;
- `evidence`: source record IDs, timestamps and relevant freshness;
- `next_action` and whether explicit approval is required;
- `idempotency_key`/operation reference for writes;
- safe, user-displayable reason codes.

Do not return secrets, unrestricted records, hidden chain-of-thought, another party's private fields, or raw database errors.

## 5. Event routes — connect capabilities without tight coupling

Domain services should write an outbox event in the same transaction as the domain change. A separate dispatcher publishes it to the Hermes task/event intake. Do not call an LLM synchronously from a stock, listing, enquiry or sales request.

Initial event catalogue:

| Event | Produced by | Hermes use | Privacy boundary |
|---|---|---|---|
| `listing.published` / `listing.updated` | Listing service | Refresh relevant public discovery index or notify an opted-in owner of a useful action | Public fields only |
| `stock.movement_recorded` | Stock service | Recalculate own-shop reorder signals | Owning business only |
| `sale.recorded` / `sale.voided` | Sales service | Update own-shop insights and demand aggregates | Owning business; aggregates must resist re-identification |
| `enquiry.created` / `enquiry.message_received` | Enquiry service | Prepare a response or alert the relevant participant | Participants and channel consent only |
| `partnership.status_changed` / `partnership.terms_accepted` | Wholesale service | Re-evaluate supplier eligibility and pending tasks | Parties to the partnership only |
| `supplier.quote_submitted` | Restock/quote service | Resume the requesting retailer's task | Request participants only |
| `notification.delivery_failed` | Notification service | Diagnose/retry within existing policy and surface an exception | Notification owner only |
| `growth.action_completed` | Growth service | Measure completed outcomes and avoid repeat nudges | Owning business only |

Events are signals to re-read current authoritative state, not permission to act. A delayed or replayed event must not bypass current partnership status, consent, mandate, quote version or user role.

## 6. End-to-end connection routes

### A. Retailer restock (first write-enabled workflow)

```text
Web / Telegram
  → task intake: “help me restock”
  → get_my_stock_position
  → find_my_eligible_suppliers
  → get_supplier_terms
  → prepare_restock_request
  → owner confirms exact supplier + item + unit + quantity
  → submit_restock_request
  → outbox: restock.requested
  → notify only selected supplier
  → supplier prepares/submits quote
  → outbox: supplier.quote_submitted
  → resume retailer task with exact quote version
  → retailer accepts or rejects
  → accepted terms snapshot + audit receipt
  → later, physical receipt is confirmed
  → existing stock service records RESTOCK movement
```

### B. Superconnector introduction

```text
Buyer / retailer / supplier intent
  → resolve actor, business, role and contact preferences
  → find_commercial_matches (eligible, evidence-backed candidates)
  → prepare_introduction (private draft; no notification yet)
  → requester reviews selected counterparty and message
  → explicit send_authorised_introduction
  → existing consent-aware enquiry / introduction service
  → participant-scoped conversation
  → record_connection_outcome
  → outcome metrics update without exposing private search history
```

A candidate match must not notify a seller. A shortlist must not be disclosed to competing sellers. Only the selected and authorised introduction is delivered.

### C. Merchant growth and daily operations

```text
Growth Coach / stock / enquiry / listing event
  → existing deterministic recommendation and analytics
  → Hermes enriches with permitted shop context
  → prepare one useful next action
  → existing notification lifecycle + deep link
  → merchant completes action in existing Mudaala screen or Telegram
  → completion event + measured outcome
```

Do not introduce a second scheduler or duplicate the Growth Coach rules.

### D. Buyer discovery

```text
Buyer intent (web or Telegram)
  → public search + existing visibility rules
  → rank actual listings and seller context
  → private shortlist to buyer
  → buyer chooses a seller
  → consent-aware contact / enquiry route
  → seller receives only the chosen enquiry
```

No merchant receives an alert about an individual buyer's searches, views or private shortlist.

### E. Supplier response and network insight

```text
Supplier receives a participant-authorised request
  → inspect own request and own catalogue
  → prepare quote
  → supplier confirms exact quantity / unit / price / delivery terms
  → retailer receives quote version
  → retailer decides
  → anonymised aggregate outcome may update network signals
```

Network intelligence may use only approved aggregates with minimum cohort sizes and privacy review. It must not expose private competitor pricing, negotiation positions, customer identities or individual demand trails.

## 7. Superconnector design boundary

Superconnector is not merely “search for a business and send a message”. It is a governed commercial connection lifecycle:

1. **Intent:** what the requester is trying to accomplish.
2. **Eligibility:** which counterparties may legitimately participate.
3. **Match:** evidence-backed candidate ranking.
4. **Preparation:** private proposed introduction and purpose.
5. **Consent:** requester chooses the counterparty and approves contact.
6. **Handoff:** existing enquiry/partnership/contact service delivers it.
7. **Follow-through:** task tracks response, quote, meeting or other agreed next step.
8. **Outcome:** connection quality and commercial outcome measured with permissioned evidence.

The relationship graph must distinguish discovered, suggested, introduced, contacted, applied, accepted, active and completed. A recommendation is not an introduction; an introduction is not an accepted partnership; a quote is not an order; an order is not fulfilment.

## 8. Delivery order and freeze

1. **Documentation and route inventory only:** reconcile every proposed logical tool against current code and permissions. No new endpoints yet.
2. **Foundation reconciliation:** resolve the existing intelligence/Hermes PR stack and durable execution branch against current main; prove tenant isolation, RLS, idempotency, leases, receipts and recovery on the exact combined head.
3. **Read-only gateway:** shop snapshot, stock, sales, public discovery, eligible suppliers and insights. Stage only after release gates are formally cleared.
4. **Channel adapter:** web first, then Telegram reusing the existing verified webhook/link/consent path. Both must submit to one task-intake service.
5. **Superconnector read/prepare:** match and draft only; no counterparty notification until explicit selection and approval.
6. **First write workflow:** restock request/quote/acceptance state machine, separate from consumer orders.
7. **Event/outbox continuation:** durable async tasks, event replay protection, notification delivery and recovery.
8. **Mandates and unattended actions:** only after concurrency-safe budgets, revocation, payment evidence, fulfilment and exception recovery are proven.

The execution freeze in `docs/MASTER_CHECKLIST.md` remains authoritative. No implementation, migration, secret provisioning, feature activation or production deployment is authorised by this route blueprint. Keep all Hermes flags OFF and all existing Mudaala deterministic paths working.

## 9. Route-level acceptance tests

- Web and Telegram requests for the same signed-in business resolve to the same Mudaala actor and task ownership.
- A forged Telegram user ID or business ID in message text cannot change identity or scope.
- A task cannot read another business's stock, sales, enquiries, supplier prices or mandate.
- A Superconnector candidate match produces no seller notification until the requester selects and authorises the introduction.
- Buyer searches and shortlists remain invisible to merchants.
- Pending supplier terms can be reviewed but cannot be used for restock submission until the exact terms and prerequisites are accepted.
- A suspended partnership blocks new requests even if an earlier event or agent memory says it was active.
- A quote revision invalidates approval of the prior quote version.
- Duplicate webhook delivery, task retry and event replay do not duplicate messages, requests, quotes, notifications or accepted commitments.
- A failed or timed-out write is reconciled before retry; an unknown outcome is never reported as a failure or success without checking the authoritative record.
- Disabling Hermes leaves Browse, shop management, Telegram deterministic commands, Growth Coach, stock and notifications operational.
- Every externally visible action has an attributable actor, mandate/approval, recipient, content/version, idempotency reference and delivery/commit status.
