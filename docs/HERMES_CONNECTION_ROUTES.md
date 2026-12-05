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

### Runtime attachment — concrete boundary

Nous Hermes Agent is a separately hosted upstream runtime, not a dependency imported by the Next.js app or Cloudflare Worker. The Mudaala control plane calls it through a Mudaala-owned `NousHermesBackend` adapter using the private OpenAI-compatible API. The runtime calls back to Mudaala only through the reviewed remote HTTP MCP/capability gateway.

```text
Mudaala task intake
  → authenticate + resolve actor/business
  → Mudaala Hermes policy, skill and budget checks
  → NousHermesBackend
  → private Nous API (/v1/chat/completions)
  → task-scoped Mudaala MCP tools
  → existing Mudaala services
  → typed TaskResult + receipt + audit
```

The Nous API key is service-to-service only. It is never shipped to the browser. The API server's default toolset includes powerful built-in tools; inspect its configured toolsets and disable unnecessary capabilities, but do not treat an in-process tool allowlist as a security boundary. Run the runtime in an OS-isolated container with no Mudaala source, host socket, production database credentials or unrestricted network egress. The upstream security policy treats an agent process as single-tenant: profiles inside one process are not separate tenant boundaries.

The exact API, MCP and hosting setup, upstream pinning, provider-cost controls and current implementation status are specified in §7 of the parent integration plan.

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
| Superconnector (future public-demand discovery) | `understand_qualified_demand`, `search_public_products`, `prepare_private_shortlist`, `prepare_authorised_introduction` | Permitted, qualified demand signals; real public Mudaala listings and shops; existing consent-aware contact/enquiry services. Not supplier–retailer matching. |
| Supplier network | `find_my_eligible_suppliers`, `get_supplier_terms` | WholesalePartnership, accepted terms snapshot, SupplierCatalogueItem and eligibility rules |
| Restock workflow | `prepare_restock_request`, `submit_restock_request`, `get_restock_request`, `prepare_supplier_quote`, `submit_supplier_quote`, `accept_supplier_quote` | New structured B2B request/quote domain service; explicitly separate from consumer `CommerceOrder` |
| Growth and insights | `get_growth_recommendation`, `get_business_insights`, `complete_growth_action` | Existing Growth Coach, analytics and growth-event services |
| Enquiries | `get_my_enquiries`, `prepare_enquiry_reply`, `send_enquiry_reply` | Participant-scoped Enquiry/EnquiryMessage and consent-aware communication services |
| Notifications | `create_task_notification`, `get_task_notifications`, `update_notification_lifecycle` | Existing Notification, push delivery and lifecycle APIs |
| Network signals | `get_aggregated_demand_signals`, `get_supplier_coverage_gaps` | Privacy-reviewed aggregate analytics only; no individual buyer searches, competitor ledgers or confidential negotiations |

Superconnector entries are future logical contracts only. This PR does not implement public-source ingestion, scraping or external publishing. Any source connector must be separately reviewed for the platform's permitted API access and use. Hermes should receive only qualified, minimised demand events—not an unrestricted stream of public posts.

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

### A. Supplier restock (separate business workflow; not the first Hermes workflow)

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

### B. Superconnector public-demand discovery (future capability)

```text
Permitted public conversation source (not implemented here)
  → source policy + intent qualification
  → pass one minimised, qualified buying request to Mudaala
  → understand the request and its product, budget and location constraints
  → search actual public Mudaala products and relevant shops
  → return a private shortlist to the requester
  → requester selects a shop and authorises contact
  → prepare a contextual introduction or reply for approval
  → use an approved contact route where permitted
  → record the outcome without exposing the buyer's private shortlist
```

This is the Boardy-like Superconnector concept. It connects public demand to real Mudaala shops and products; it is not supplier–retailer matching. Observe and prepare are the initial conceptual modes. Any external reply remains subject to the source platform's rules and separate approval. No seller sees a buyer's searches or shortlist, and no merchant is notified before the buyer authorises contact.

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

Superconnector means **public demand → real Mudaala products and shops → buyer-authorised connection**.

Its essential boundaries are simple: use only permitted, qualified public signals; match against actual published Mudaala inventory; keep the buyer's shortlist private; and contact a merchant only after the buyer selects and authorises the introduction. It is not a generic chatbot, a scraping-everything system or the supplier–retailer restock workflow.

Platform connectors, source-specific permissions, costs and any automatic replies are outside this PR and require separate review.

## 8. Delivery order and freeze

1. **Finish the documentation and route inventory:** keep logical tools small and map them to existing Mudaala services.
2. **Reconcile the Hermes foundation:** resolve the existing control-plane PR stack and durable-execution work against current main; prove tenant isolation, RLS, idempotency, leases, receipts and recovery on the exact combined head.
3. **Connect the isolated Nous runtime in staging:** use the existing backend interface and a narrow, task-scoped Mudaala tool gateway only after release gates are formally cleared.
4. **Prove read-only value:** start with a small set of existing Mudaala capabilities and no new required chatbot or admin dashboard.
5. **Select one write workflow separately:** only after read-only proof and a clear product decision; do not assume supplier restocking is first.
6. **Consider Superconnector source adapters later:** only after platform-specific permission, cost and usage rules are verified. External replies remain a separate, approval-gated capability.
7. **Consider standing mandates last:** only after budgets, revocation, audit and recovery are proven.

The execution freeze in `docs/MASTER_CHECKLIST.md` remains authoritative. No implementation, migration, secret provisioning, feature activation or production deployment is authorised by this route blueprint. Keep all Hermes flags OFF and all existing Mudaala deterministic paths working.

## 9. Route-level acceptance tests

- Web and Telegram requests for the same signed-in business resolve to the same Mudaala actor and task ownership.
- A forged Telegram user ID or business ID in message text cannot change identity or scope.
- A task cannot read another business's stock, sales, enquiries, supplier prices or mandate.
- A qualified public-demand match uses actual Mudaala products and shops; no seller is notified until the requester selects and authorises contact.
- Buyer searches and shortlists remain invisible to merchants.
- Pending supplier terms can be reviewed but cannot be used for restock submission until the exact terms and prerequisites are accepted.
- A suspended partnership blocks new requests even if an earlier event or agent memory says it was active.
- A quote revision invalidates approval of the prior quote version.
- Duplicate webhook delivery, task retry and event replay do not duplicate messages, requests, quotes, notifications or accepted commitments.
- A failed or timed-out write is reconciled before retry; an unknown outcome is never reported as a failure or success without checking the authoritative record.
- Disabling Hermes leaves Browse, shop management, Telegram deterministic commands, Growth Coach, stock and notifications operational.
- Every externally visible action has an attributable actor, mandate/approval, recipient, content/version, idempotency reference and delivery/commit status.
