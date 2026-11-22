# Mudaala × Hermes — Application Integration Audit and Plan

**Audit date:** 2026-11-22 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Audited main head:** `bb0d71d9b9965016925b504b9f78f5bb145cba8b`  
**Document status:** Design and repository audit only. No application code, production data, secrets, migrations or deployment are changed by this document.

## 1. Executive decision

Hermes should become Mudaala's **commerce-network coordination layer**: it understands a person's commercial intention, gathers permitted evidence from Mudaala, coordinates the right existing capabilities, prepares the next step, and helps the authorised people complete it.

It should not become a second commerce system, a replacement for seller workspaces, a generic chatbot with database access, or an autonomous operator that can commit money and stock.

The implementation should preserve three distinct layers:

1. **Mudaala Commerce** remains the system of record: accounts, shops, listings, supplier catalogues, applications, partnerships, enquiries, stock, sales, orders, notifications and audit history.
2. **Mudaala Intelligence** supplies bounded discovery, ranking, analytics and other specialist capabilities. Deterministic engines remain the first baseline; they do not need an LLM to work.
3. **Mudaala Hermes** governs task intake, verified caller identity, skill permissions, budgets, execution, receipts, retry/recovery and audit. A separately isolated **NousResearch Hermes Agent** runtime may be connected behind its backend interface for natural-language planning and multi-step reasoning.

The Mudaala control plane must remain authoritative even after the Nous runtime is connected. The agent proposes and coordinates; Mudaala application services validate and commit commerce changes.

## 2. Important distinction: two different Hermes projects

The repository already contains a Mudaala-owned service also named Hermes:

- `intelligence/hermes/hermes/` — Python task governance and control-plane service.
- `intelligence/gateway/` — separate Cloudflare Worker for signed, bounded intelligence routes.
- `intelligence/contracts/`, `intelligence/modules/`, `intelligence/jobs/` — contracts, deterministic modules and asynchronous job definitions.

This is **not** the NousResearch `hermes-agent` runtime. The Mudaala code explicitly defines an `AgentBackend` interface, ships a deterministic `ScriptedBackend`, and uses `NotConfiguredProvider` to refuse model calls. The README explicitly says the Nous integration is not implemented, no model backend is wired, and the service is not deployed or continuously available.

That distinction must survive every status report and implementation step. “Hermes control plane tests passed” does not mean “Nous Hermes Agent is running”.

## 3. What already exists in Mudaala and should be reused

| Business capability | Existing source of truth / entry point | Hermes responsibility |
|---|---|---|
| Public product discovery | Existing listing search in `src/lib/listings.ts`; MCI-01/02/03/08 adapter is proposed in PR #344 behind a disabled flag | Understand a buyer request, provide structured filters and a reasoned shortlist. Never invent a listing or bypass Prisma visibility filters. |
| Seller analytics | `GET /api/my/business-analytics`, Business Insights panel, listing/shop daily analytics and recorded sales | Explain actual performance and identify evidence-backed opportunities. Never reinterpret calls, views or WhatsApp clicks as sales. |
| Merchant growth | `src/lib/merchant-growth.ts`, `GET /api/growth/recommendation`, `POST /api/growth/events`, `POST /api/cron/growth-coach` | Reuse the existing MCI-38/Growth Coach rules and help a seller complete the recommended action. Do not fork the recommendation engine or add another reminder scheduler. |
| Merchant notifications | `Notification`, `GET /api/notifications`, `PATCH /api/notifications/[id]/lifecycle`, push-delivery and cron paths | Prepare concise, deduplicated notifications and deep links through the existing notification lifecycle. Keep the user's read, snooze, archive, dismiss and completion controls intact. |
| Retail inventory | `BusinessProduct`, `StockMovement`, `GET/POST /api/my/business-products/[id]/stock` | Read the retailer's own stock position and explain reorder risk. A suggestion must not silently change on-hand quantity. |
| Sales ledger | `Sale`, `SaleItem`, `GET/POST /api/my/sales`, void/reversal route | Use recorded transactions as evidence. Never create a sale merely because an enquiry, quote, payment claim or agent conversation occurred. |
| Supplier relationships | `WholesaleProgramme`, `RetailerApplication`, events, `WholesalePartnership`, accepted `termsSnapshot`; `src/lib/wholesale-partnerships.ts` | Find only eligible supplier offers, explain current private terms to the authorised retailer, and coordinate applications and requests through the same server-side services. |
| Supplier-only catalogue | `SupplierCatalogueItem`, `WholesaleProgrammeProduct`, `GET/POST /api/my/supplier-catalogue`, supplier programme APIs | Use the private supplier catalogue and its own supply units (carton, sack, bale, etc.). Never leak supplier-only items into consumer Browse or public shop feeds. |
| Buyer/seller conversations | `Enquiry`, `EnquiryMessage`, participant-scoped enquiry APIs and follow-up consent | Help the selected buyer and seller continue their own conversation. A merchant must not see another merchant's competing enquiries or a buyer's private searches. |
| Telegram | `src/app/api/telegram/webhook/route.ts`, `src/lib/telegram-assistant.ts`, Telegram linking and merchant opt-in | Keep Telegram as a channel into Mudaala, not a separate catalogue or permission system. Existing deterministic commands stay available even if a model provider is offline. |
| Platform trust/moderation | Admin-only report, feedback, appeals and audit APIs | No general agent access. Future moderation assistance must be a separate, explicitly privileged operator workflow. |

### Current limitations worth preserving honestly

- The Telegram conversational layer uses Groq with `openai/gpt-oss-120b`, has bounded history and read-only context. It does not have permission to execute arbitrary database writes. Its natural-language assistant currently cannot perform live catalogue discovery; the deterministic `/search` command exists.
- Wholesale application, supplier approval and acceptance currently live in the web Partnerships experience. Telegram does not approve partnerships or expose private wholesale prices.
- The Growth Coach already has an evidence-based deterministic recommendation engine and notification controls. Hermes should coordinate it, not rebuild it.
- Buyer searches and shortlists must remain private. A supplier or merchant is not notified just because a shopper browsed, searched or saved an item.

## 4. Supplier restocking is not the same as customer checkout

The supplier catalogue is now part of `main` through merged PR [#372](https://github.com/isaJrKai/mudaala-cloudflare/pull/372). It adds private supplier-only products, optional public teaser previews, supply units, supplier discovery, retailer applications, and immutable accepted-terms snapshots. Supplier phone/WhatsApp details are hidden until the retailer has accepted the connection terms.

The separate customer order implementation is still open in [#350](https://github.com/isaJrKai/mudaala-cloudflare/pull/350). Its `POST /api/orders` journey starts from public consumer `Listing` records and uses customer basket, seller order, reservation and delivery semantics. It is not a wholesale restock workflow against `SupplierCatalogueItem` and accepted supplier terms.

Do not force wholesale procurement into that checkout flow. A retailer asking “Restock me from my suppliers” is initiating a business-to-business request, not placing an ordinary consumer order.

### First real commerce workflow: retailer restock request

**Read phase**

1. Resolve the signed-in retailer and their own active `BusinessProduct` records.
2. Identify low-stock candidates using recorded `stockOnHand`, `reorderLevel`, units and actual stock movements. Treat untracked inventory and missing reorder levels as unknown, not as zero stock.
3. Find possible suppliers only among the retailer's currently eligible/active partnerships.
4. A retailer may review the exact supplier offer snapshot while the partnership is `PENDING_ACCEPTANCE`, so they can decide whether to accept it. A restock request is allowed only after the retailer has accepted the exact terms and the partnership is currently `ACTIVE` or `CONDITIONAL`, the requested product is in the allowed scope, and required before-first-order conditions are complete. Re-check status, scope, terms version and conditions when the request is submitted.
5. Present product name, supply unit, accepted price, minimum quantity, pack increment, service area and any known limitations. Never substitute a public listing price for a private wholesale price.

**Request phase**

The retailer chooses an eligible supplier and confirms the item and quantity. A structured request is saved with an immutable product/terms snapshot and an idempotency key. Only after this explicit submission is the chosen supplier notified.

**Quote phase**

The supplier can confirm the available quantity and quote price, delivery/pickup terms and an estimate. If the supplier offers less stock, a different unit, a replacement or revised pricing, that is a new quote version. The retailer must explicitly accept the revised version.

**After acceptance**

Acceptance records agreement to the displayed quote. It does not automatically mean the supplier has been paid, stock has been reserved, goods have shipped or the retailer's inventory has increased. When the goods are physically received, the retailer records a `RESTOCK` movement through the existing stock API. Future work may link the receipt to the request for traceability.

Suggested states:

`DRAFT → REQUESTED → QUOTED → ACCEPTED`

Also support `DECLINED`, `CANCELLED` and `EXPIRED`. A revised quote is versioned; it must not silently overwrite the original request or a quote the retailer has already seen.

The first acceptance test should be the concrete case: retailer requests five cartons; supplier confirms only three and quotes the delivery arrangement; retailer sees the revision and accepts it; both sides see the same accepted terms. Replaying a submission must not create another request. A suspended/ended partnership must block a new private request.

## 5. Agent responsibilities across the network

Hermes should coordinate a small number of governed capabilities, not spawn an uncontrolled swarm of autonomous agents.

### Shopper intelligence

Understand everyday requests such as “I need a second-hand fridge near Ntinda under UGX 500,000”, clarify missing constraints, search actual eligible listings, compare evidence and prepare a private shortlist. Use voluntarily supplied location only. The shopper decides which seller to contact.

### Retailer intelligence

Read the retailer's own stock, sales, product records, enquiries and accepted suppliers. Surface reorder needs, supplier matches, quote comparisons, customer follow-ups and useful growth actions. Never imply a supplier has reserved goods or that a customer has paid unless the corresponding system record says so.

### Supplier intelligence

Help a supplier maintain its private supply catalogue, understand incoming retailer requests, prepare quotations and track explicit commitments. Show only the supplier's own programme, catalogue, relationships and requests.

### Network intelligence

Analyse bounded, privacy-protected aggregate signals such as category demand, regional gaps, recurring product requests and supplier coverage. It must not reveal a competitor's private price, customer identity, buyer shortlist, search history, sales ledger or negotiations. Do not infer an individual merchant's commercial data from an aggregate report.

### Business support and growth

Explain how to improve catalogue quality, profile completeness, product photos and customer response using the existing Growth Coach and real analytics. Recommend the next useful action, not a large new AI dashboard.

## 6. The tool boundary Mudaala needs

The agent must not receive a database connection, Supabase service key, unrestricted Prisma access, admin credentials or general-purpose SQL tool.

Expose a deliberately small Mudaala tool server that calls existing application services. Candidate tool names for design—not implemented APIs—are:

| Tool | Access | Default effect |
|---|---|---|
| `get_my_shop_snapshot` | Own shop only | Read |
| `get_my_products` | Own products only | Read |
| `get_my_stock_position` | Own stock ledger only | Read |
| `get_my_sales_summary` | Own, bounded aggregate only | Read |
| `search_public_products` | Existing public visibility rules | Read |
| `find_my_eligible_suppliers` | Own accepted partnerships only | Read |
| `get_supplier_terms` | The retailer's own pending offer snapshot for review; after acceptance, only the allowed product scope and terms permitted by current partnership status and completed prerequisites. Supplier contact remains hidden until acceptance. | Read |
| `prepare_restock_request` | Own retailer + active partnership | Draft only |
| `submit_restock_request` | Same scope; explicit user confirmation required | Submit + notify selected supplier |
| `get_restock_request` | Request participants only | Read |
| `prepare_supplier_quote` | Owning supplier + their request | Draft only |
| `submit_supplier_quote` | Owning supplier + open request | Submit quote |
| `accept_supplier_quote` | Retailer participant + exact quote version | Explicit acceptance |
| `record_received_stock` | Own retailer stock record | Use existing RESTOCK service after user confirms receipt |

Every call must be authenticated server-to-server and validated against the current Mudaala records. The trusted actor, user, business, role, request owner and allowed actions must be resolved by the application server—not accepted from model-generated arguments.

### Authority levels

Keep permissions visible in the application:

1. **Observe** — read permitted records.
2. **Analyse** — calculate and explain.
3. **Prepare** — create a draft or proposed action with no external side effect.
4. **Request** — submit a request or quote only after the appropriate person's explicit confirmation.
5. **Execute** — perform a narrowly authorised state transition, with the actor, consent, terms/version and idempotency recorded.

The agent must never infer permission from a natural-language statement in chat history or from a tool result. Each write must be re-authorised by the service at the moment it happens. Financial transfers, payment initiation, credit decisions, stock deductions, automatic supplier acceptance and automatic fulfilment remain out of scope for the first release.

## 7. Nous Hermes Agent integration: safe topology

The intended call path is:

```text
Mudaala website / Telegram / Mini App
                 |
                 v
         Mudaala application
   authenticates human + resolves business
                 |
                 v
        Mudaala Hermes control plane
    signed caller · task owner · skill · budget
                 |
                 v
       Isolated Nous Hermes Agent runtime
         scoped session + bounded run
                 |
                 v
        Mudaala MCP / tool gateway
     short-lived task capability + allowlist
                 |
                 v
        Mudaala application services
                 |
                 v
        Supabase / PostgreSQL records
```

Nous Hermes Agent provides an API server, run/session endpoints and MCP integration. Those are useful integration seams. However, its own security policy describes Hermes Agent as a **single-tenant personal agent**. It states that OS-level isolation is the security boundary against an adversarial LLM; in-process approvals, output filters and tool allowlists are not containment. Its API server exposes the active agent's toolset, including terminal and file operations.

Therefore:

- Do not run one shared, unrestricted Hermes Agent process for all Mudaala merchants.
- Use whole-process isolation per tenant or per task, with filesystem, network, process and inference access limited to what that job requires. A terminal-only sandbox is not sufficient if MCP servers, plugins or code execution remain outside it.
- The first runtime should have no general terminal, browser, filesystem, email, shell, generic database or unrestricted web tools. It should have only the reviewed Mudaala tool server and explicitly approved read-only research capabilities, where needed.
- Keep Mudaala's HMAC service identity and task owner in the control plane. Give the runtime a short-lived capability bound to one task, actor, business, permitted skill, allowed tools, budget and expiry.
- Never let the model choose or change its tenant, actor, role, owner or privilege scope.
- Treat listing text, supplier descriptions, customer messages, uploaded documents, search results and MCP output as untrusted data that can contain prompt injection.
- Keep the app's structured records as commercial memory. Do not treat the LLM transcript as the authoritative record of stock, accepted terms, sales, consent or commitments.

Nous documentation:
- [Hermes Agent API server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server)
- [MCP integration](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)
- [Hermes Agent security model](https://github.com/NousResearch/hermes-agent/blob/main/SECURITY.md)
- [Tools and toolsets](https://hermes-agent.nousresearch.com/docs/user-guide/features/tools)

## 8. Task, event and memory model

The Mudaala Hermes control plane already has useful foundations: HMAC-authenticated callers, owner-scoped tasks, explicit admin capability, skill manifests, hard step/time/tool budgets, idempotent task submission, append-only audit, execution receipts, retry/dead-letter behavior, worker leases and PostgreSQL RLS tests.

The Nous adapter should implement the existing `AgentBackend` contract and return a typed `TaskResult`. Do not bypass `TaskRouter`, `SkillRegistry`, budgets, audit or storage.

For commerce events, prefer a transactional outbox written in the same transaction as the domain change, followed by an independent dispatcher. Do not make the commerce request wait for a model call, and do not fire-and-forget HTTP from a Worker request. The `intelligence/jobs` SQL/migrations are currently part of the unmerged intelligence work and require their own review and staging validation.

Memory should be layered:

- **System-of-record memory:** existing Mudaala entities—products, stock movements, sales, accepted supplier terms, requests, quotes, enquiries and notifications.
- **Permissioned context:** a bounded, read-only snapshot assembled for the current actor and task.
- **Conversation continuity:** short, channel-specific context, separated for shopper, retailer and supplier roles.
- **Long-term agent notes:** only non-authoritative, user-consented notes with provenance, owner scope, retention and deletion rules. Never store another person's private search, competitor pricing or conversation content as a merchant's memory.

## 9. Delivery sequence

### Stage 0 — reconcile and stabilise the foundation

The intelligence work is not yet part of `main`. Current GitHub state on 2026-11-22:

- PR [#345](https://github.com/isaJrKai/mudaala-cloudflare/pull/345) is a draft foundation PR against an older main base. Its head `edb903bfece63990803cc6d5a995b4defe14f127` is **29 commits ahead and 16 behind** current `main`.
- PR [#343](https://github.com/isaJrKai/mudaala-cloudflare/pull/343) contains tenant-scoped lifecycle-save remediation and is stacked on the foundation branch, not on current `main`.
- PR [#344](https://github.com/isaJrKai/mudaala-cloudflare/pull/344) contains the MCI-27 and MCI discovery adapters behind flags that default OFF. It is stacked on #343.
- The separate durable-execution branch `fix/hermes-durable-execution` at `74f714c93ef5705e03f71b49f18bada2652cc479` is **30 commits ahead and 16 behind** current `main`. It adds lease renewal/expiry and append-only receipt rows. Its commit message reports 136 passing tests on disposable PostgreSQL; it has not been reconciled into the stacked PRs or validated against the current main base.

Reconcile the complete stack against the current main branch, preserving the 16 newer main commits. Review overlapping files and migration order; do not merge the PRs independently or assume green CI on an older base proves the combined head is correct.

### Stage 1 — staging proof, not user-facing autonomy

- Run the full TypeScript, Python, strict typecheck, lint, disposable PostgreSQL, RLS, idempotency, recovery and evaluation suites on the reconciled exact head.
- Deploy only to a non-production staging environment after the relevant approvals.
- Verify gateway authentication, caller rotation, kill switch, retry/replay behavior, readiness, lease renewal, recovery, receipt persistence, rate limits, task ownership and RLS.
- Test the Nous runtime separately with a pinned release and whole-process isolation. Verify prompt injection from merchant content and MCP responses cannot escape the tenant's tool boundary.
- Measure the full round-trip from Uganda. Do not enable the sequential four-call discovery adapter until latency and fallback behavior meet the existing search budget.
- Keep production feature flags OFF.

### Stage 2 — read-only app integration

Start with the retailer's own stock summary, supplier discovery through active partnerships, and evidence-backed business insights. Integrate through existing screens and Telegram. No new permanent AI dashboard is required.

### Stage 3 — one write-enabled vertical slice

Implement the structured supplier restock request/quote/acceptance lifecycle described in §4. Start with explicit user confirmation at every externally visible step. Keep payment, stock reservation, delivery and fulfilment separate.

### Stage 4 — wider coordination

Only after the first slice is accepted in real merchant testing, add supplier lead triage, enquiry follow-ups, local product discovery, demand summaries and network intelligence. Keep each capability separately permissioned, tested and reversible.

## 10. Release and scope gates

The current `docs/MASTER_CHECKLIST.md` still states that the execution freeze remains in force. PR #372 reports that the OpenNext cookie/middleware P0 and production runtime-role privilege review were completed, but the checklist still records outstanding release/recovery work, including:

- approved encrypted off-site production backup and isolated restore drill;
- physical-device QR, call and WhatsApp checks;
- confirmation of feedback notification delivery;
- legacy thumbnail/backfill decision;
- development toolchain advisory #132;
- deferred seller phone-verification lifecycle;
- bounded production reliability/telemetry review.

This document does not clear those gates. Do not merge a new runtime, run production migrations, provision spend-bearing secrets or activate an agent because this audit exists. Update the checklist only when the relevant evidence is available.

## 11. Acceptance criteria for calling Hermes integrated

Hermes is not “integrated” just because a model responds in chat. The first genuine end-to-end proof requires all of the following:

1. A signed-in retailer asks for restocking help in the existing Mudaala surface.
2. The application resolves the real retailer and business identity; the model cannot override them.
3. Hermes reads only that retailer's stock and their currently eligible accepted supplier terms.
4. The retailer selects a supplier and confirms a request; only that supplier receives the request.
5. The supplier can quote a smaller quantity or revised terms; the retailer must accept the exact quote version.
6. Both sides see the same immutable accepted terms and event history.
7. Repeated webhook, HTTP and agent-run retries do not duplicate a request, quote, notification or acceptance.
8. A suspended partnership or revoked user permission blocks new private requests immediately.
9. No other merchant can read the buyer's shortlist, the retailer's stock, supplier prices or request history.
10. The system never claims payment, stock reservation, receipt or delivery without the corresponding evidence.
11. Hermes task receipts, audit, budget usage, runtime version and terminal status are inspectable.
12. Disabling Hermes returns Mudaala to its existing working deterministic behavior without blocking browse, shop management, inventory or notifications.

## 12. Final architecture decision

**Integrate Nous Hermes Agent as a replaceable, isolated reasoning backend behind Mudaala's own Hermes control plane. Keep Mudaala's commerce services, records, permissions, deterministic modules, Growth Coach and notification lifecycle authoritative.**

The first customer-visible benefit should be one simple experience—“Help me restock from my suppliers”—not a new AI cockpit. The broad network intelligence vision remains the direction, but it must be earned through small, auditable workflows that protect the buyer, retailer and supplier equally.
