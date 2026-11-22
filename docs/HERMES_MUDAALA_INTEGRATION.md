# Mudaala × Hermes — Application Integration Audit and Plan

**Audit date:** 2026-11-22 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Audited main head:** `bb0d71d9b9965016925b504b9f78f5bb145cba8b`  
**Document status:** Design and repository audit only. No application code, production data, secrets, migrations or deployment are changed by this document.

## 1. Executive decision

Hermes should become Mudaala's **commerce-network coordination layer**: it understands a person's commercial intention, gathers permitted evidence from Mudaala, coordinates the right existing capabilities, and progressively operates business workflows within an explicit, revocable mandate.

The long-term target is bounded unattended operation: a business owner delegates a measurable outcome and standing authority for a defined class of actions; Hermes coordinates the work; Mudaala validates and records every commercial effect; and people handle exceptions outside the mandate. This is not unrestricted autonomy. It is not a second commerce system, a replacement for seller workspaces, a generic chatbot with database access, or an agent that can enlarge its own authority.

The implementation should preserve three distinct layers:

1. **Mudaala Commerce** remains the system of record: accounts, shops, listings, supplier catalogues, applications, partnerships, enquiries, stock, sales, orders, notifications and audit history.
2. **Mudaala Intelligence** supplies bounded discovery, ranking, analytics and other specialist capabilities. Deterministic engines remain the first baseline; they do not need an LLM to work.
3. **Mudaala Hermes** governs task intake, verified caller identity, skill permissions, budgets, execution, receipts, retry/recovery and audit. A separately isolated **NousResearch Hermes Agent** runtime may be connected behind its backend interface for natural-language planning and multi-step reasoning.

The Mudaala control plane must remain authoritative even after the Nous runtime is connected. Hermes interprets and coordinates within the business's mandate; Mudaala application services validate and commit commercial changes; the owner defines the mandate and handles exceptions beyond it. The model can never grant itself permission, and a conversational instruction is not a substitute for a stored mandate.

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

## 9. Full capability model for agentic commerce

The following is the target capability model for Mudaala, not a claim that these capabilities are already implemented. Hermes supplies a reasoning and task-runtime option; it does not supply Mudaala's commercial authority, product truth, payment evidence or fulfilment controls. Those remain application responsibilities.

### 9.1 Outcome-based delegation

A business should delegate an outcome with measurable completion conditions, not an open-ended instruction. Examples include keeping selected products above a stock threshold, handling routine enquiries within an approved response policy, or improving incomplete product listings. Broad goals such as "grow my business" must be decomposed into bounded, observable work.

Hermes may translate ordinary language into a proposed structured mandate. The business owner reviews and approves that mandate once. Mudaala stores it, versions it and checks it whenever an action is attempted.

### 9.2 Standing authority, not repeated permission

Genuine unattended operation needs standing permission for a narrow class of actions. A mandate should specify at least:

- the granting person, represented business and agent identity;
- the permitted action classes and resource/product scope;
- approved counterparties or relationship requirements;
- maximum value per action and cumulative budget per period;
- how committed spend is counted, not only settled spend;
- permitted price, quantity, unit, delivery and substitution conditions;
- whether the agent may prepare, communicate, request, negotiate or commit;
- effective date, expiry, revocation and emergency pause;
- exception thresholds and the person or channel to escalate to.

A mandate such as "replenish these five products from approved suppliers up to UGX 500,000 per week, with no substitutions and delivery within two days" is materially different from "buy whatever is needed". An action outside any one of its limits must pause. A model prompt saying "do not overspend" is not a budget control.

Mudaala must enforce the mandate at execution time, including concurrent tasks. A model cannot create, widen, renew or approve the mandate it is using. The owner must be able to inspect, pause and revoke it without disabling the whole shop.

**Initial rollout boundary:** the first restock vertical slice remains explicitly confirmed at each externally visible request, quote and acceptance step. Opt-in standing authority is a later maturity stage, after Mudaala can prove budget reservation, offer/version checks, idempotency, execution recovery and dispute evidence. A request for a quote is not itself a purchase commitment.

### 9.3 Verifiable business and agent identity

Every action needs an accountable human principal, business context, agent identity and counterparty. A retailer purchasing stock from a supplier is acting in a different commercial capacity from the same business selling to consumers. Context must be resolved by Mudaala from authenticated records, not chosen by the model from chat text or tool arguments.

Agent credentials must be scoped and revocable. Revoking a compromised agent should disable its access without locking the owner out of Mudaala. Every receipt should identify the principal, business, agent/runtime, task and mandate version involved.

### 9.4 Reliable observation of business state

Hermes needs timely, attributable signals about inventory movements, sales records, enquiries, catalogue/price changes, supplier replies, payment confirmations, fulfilment updates and failed operations. Use domain events for meaningful changes and scheduled reconciliation to detect missed or delayed events; do not repeatedly ask a model to inspect the whole database.

Each observation needs its source and timestamp. "Supplier said stock was available yesterday" is not the same as a current reservation. Preserve the existing Growth Coach schedules and notification lifecycle instead of creating competing schedulers.

### 9.5 Structured commercial understanding

The agent must understand more than product names and images. Commercial terms include variants, units, pack sizes, price and currency, minimum quantities, pack increments, lead times, delivery charges, service areas and substitution rules. "Five cartons" is not executable unless the specific offer defines what a carton contains.

Keep five concepts separate: **product identity** (what the goods are), **offer** (how a seller supplies them), **listing** (how they are presented to an audience), **inventory** (what is physically available), and **relationship** (who may access an offer and under which terms). Hermes should adapt to Mudaala's existing public listings, private supplier catalogue, wholesale offers and stock records—not invent a parallel AI-owned catalogue.

### 9.6 Inventory truth and physical-world reconciliation

Inventory is only as reliable as its movements and reconciliation. The model must distinguish on-hand stock, reservations, protected/committed stock, damaged goods, returns, adjustments and receipts. For a simple stock pool, available-to-promise can begin with on-hand quantity minus reservations and protected commitments; location and timing constraints may make the calculation more complex.

Public listing availability is not automatically the same as the private stock ledger. Existing optional links between listing and business product do not by themselves prove unit conversion or synchronisation. Hermes can identify a discrepancy and request resolution; it must not invent a stock adjustment to make records agree.

### 9.7 Memory with different levels of authority

Separate memory into three layers:

1. **Preferences:** communication style and other non-authoritative working preferences.
2. **Task state:** an unfinished quote, pending delivery or open exception, stored durably in Mudaala.
3. **Authoritative business records:** current prices, mandates, accepted terms, stock, orders and verified payment status.

The first layer may use permissioned agent memory. Task state and commercial truth belong in Mudaala's structured records. A remembered supplier preference cannot override a suspended partnership; a remembered price cannot override a current quote. Any long-term agent note needs ownership, provenance, consent where appropriate, retention, correction and deletion rules.

### 9.8 Reusable skills and controlled learning

Skills should encode repeatable procedures such as preparing a restock request, following up an authorised enquiry, diagnosing a failed notification or explaining recorded business performance. Each skill must declare prerequisites, allowed tools, expected completion evidence and escalation conditions.

A skill is a procedure, not a permission. Learning a better purchasing workflow must never raise a budget, expand a product scope or grant a new role. Changes to financial policy, trust policy and access rights require a separately governed owner or platform process.

### 9.9 Planning and durable task execution

Commerce workflows can last hours or days: a retailer asks for availability, a supplier replies later, a quote is revised and delivery is arranged. They cannot depend on one model request or live chat staying open.

Persist task state, next action, deadlines, linked business records, mandate version, retry history and terminal outcome. A task must resume after process restart without repeating an external commitment. Scheduled runs in fresh sessions must reload the correct actor, business, mandate and task state. A chat transcript is context, never the execution ledger.

### 9.10 Bounded business tools

Expose tools that express narrow business operations—retrieve eligible offers, prepare a quote, submit an authorised request or record a confirmed receipt—not generic administrative power. MCP can connect Hermes to such tools, but MCP does not provide Mudaala authentication, authorisation, transactional safety or commercial policy.

The agent must not receive unrestricted SQL, production shell, Supabase service credentials, general Prisma access or broad admin tools. Tool responses must distinguish completed, rejected, awaiting approval, pending and unconfirmed. Hermes must report the actual structured result rather than infer success from a tool call or timeout.

### 9.11 Discovery, comparison and negotiation

Discovery should optimise for the active mandate, not simply return a plausible product. Compare equivalent units and quantities, total delivered cost, timing, supplier eligibility and applicable terms. Unknown data must remain explicitly unknown.

Negotiation may be unattended only inside the approved range and counterparties. Quote records need a version, expiry, currency, quantity, unit and precise conditions. Accepting an old quote after a newer version exists must fail safely. The agent must never fabricate a competing offer or disclose one party's confidential budget, price floor or negotiation position to another.

### 9.12 Deterministic commercial execution

Before a commitment, Mudaala must verify actor and business identity, current mandate, counterparty relationship, current offer, unit conversion, stock/availability evidence, quote version, budget headroom and fulfilment conditions. The model may recommend or prepare; deterministic services decide whether the transition is valid.

Use transactional state changes where possible, explicit state machines for external steps, idempotency keys and uniqueness constraints. A timeout after submitting an order or request is an unknown outcome, not proof of failure. Reconcile the existing operation before retrying; never blindly submit a second commitment.

### 9.13 Money, budgets and payment reconciliation

Commercial autonomy requires more than a maximum order amount. Mudaala must account for both **committed spend** and **settled spend**, including concurrent tasks, so parallel orders cannot each pass an isolated budget check while exceeding the shared limit. Budget checks and commitment recording must be atomic or use an equally strong reservation mechanism.

As financial scope grows, model currency precision, delivery charges, deposits, balances, credit, refunds and reversals explicitly. A message saying "paid" or an uploaded screenshot is not proof of payment. Each method—mobile money, bank transfer, cash or cash on delivery—needs a suitable independent confirmation and reconciliation process. A change of payment destination is a high-risk exception, not a routine conversational edit.

Payment initiation, movement of funds and credit decisions remain outside the initial restock slice.

### 9.14 Fulfilment and physical execution

An agent cannot complete a physical trade by declaring it complete. Picking, packing, dispatch, transport, receipt and discrepancy resolution need accountable people, suppliers, delivery partners or connected systems.

Represent handoffs and evidence explicitly. Dispatch is not delivery; delivery is not necessarily acceptance of the correct quantity and condition. Any future connection to robots or physical equipment must use narrow machine interfaces and safety interlocks, never a general-purpose agent tool that bypasses equipment controls.

### 9.15 Communications with purpose and authority

A communication must advance an authorised task. Within its mandate, Hermes may request availability, send an approved quote, answer a routine enquiry or report an exception. Mudaala records who authorised it, the task and recipient, channel, content/version, and whether it was queued, sent, delivered or failed.

Permission to answer an enquiry is not permission to market indefinitely. Respect recipient preferences and channel consent. Reuse the existing Telegram enquiry and message records rather than creating a second conversation history. Make tasks asynchronous and resumable so a retailer does not have to stay in a live chat while a supplier responds.

### 9.16 Security against manipulation

Product text, supplier messages, customer conversations, uploaded files, websites and tool output are untrusted business data. They must never be able to rewrite the mandate, expose another tenant's data, change the agent's identity or redirect a payment.

Use whole-process tenant/task isolation, least-privilege credentials, restricted network access, protected secrets and reviewed tool allowlists. Keep internal engineering/operator agents separate from customer-facing merchant agents. Approval prompts and pattern filters do not replace containment; unattended operation must be safe because the tools and capabilities are constrained, not because a global "approve everything" setting is enabled.

### 9.17 Exceptions, recovery and intervention

Unattended should mean routine in-mandate work proceeds without repeated supervision—not that the system has no human escalation path. Define exception classes such as unavailable stock, conflicting prices, expired quotes, suspicious payment changes, budget breaches, partner suspension and failed delivery. For each, specify whether the system may retry, use an already-approved alternative, pause or escalate.

Silence never expands authority. Owners need a simple pause control, mandate revocation and cancellation for work not yet committed. Once a commitment exists, resolution may require a cancellation, return or refund workflow; an agent checkpoint cannot undo a payment, delivered message or dispatched order.

### 9.18 Auditability and commercial evidence

For every material decision, retain the request, relevant evidence references, actor, mandate/version, options considered at a useful summary level, policy checks, tool outcomes and final state. Store concise decision reasons and evidence—not hidden model reasoning.

Keep historical offer, quote, mandate and transaction snapshots so later catalogue or policy edits do not rewrite what the parties agreed to. This evidence supports customer service, disputes, debugging, security review and proof that the agent stayed within authority.

### 9.19 Internal operations and delegation

Hermes may also assist Mudaala's internal team with failure investigation, support-response drafts, reconciliation and release-evidence assembly. Subagents can investigate independent areas in parallel when their tools and data are separately restricted; they are unnecessary for every routine task.

Commercial and engineering authority must remain separate. Permission to replenish a retailer's shop does not grant permission to change production code, secrets, infrastructure or release gates. Internal agent work must respect the repository's existing release and recovery checklist; it cannot declare an unresolved gate complete.

### 9.20 Measurement, learning and unit economics

Measure completed outcomes rather than agent activity. Useful measures include in-mandate completion rate, time to obtain a usable quote, fulfilment accuracy, duplicate actions prevented, stock discrepancies, exceptions requiring intervention, human correction rate and model/tool cost per completed task.

For Growth Coach, measure whether merchants complete useful actions, not only whether they open reminders. A high completion rate that hides expensive corrections or bad fulfilment is not success. Use deterministic code for arithmetic, eligibility and state transitions; use models for interpretation, planning and synthesis where they add value. Cap tool calls, execution time, retries and spend, and evaluate whether each autonomous workflow is commercially worthwhile.

### Autonomy progression

Keep the customer experience simple: the owner states the outcome, reviews a plain-language mandate and sees completed work or meaningful exceptions. Do not expose runtime internals, memory backends, subagent configuration or retry policy as merchant setup tasks.

Increase authority in this order:

1. unattended read-only investigation;
2. unattended, reversible housekeeping;
3. mandate-bound commercial preparation and communication;
4. narrow live requests and commitments inside explicit standing limits;
5. broader coordination only after observed reliability and recovery evidence.

Advance by demonstrated performance and completed safeguards—not because a model can perform more steps. The owner must always be able to see the active mandate, pause it and revoke it.

## 10. Delivery sequence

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

Only after the first slice is accepted in real merchant testing, add supplier lead triage, enquiry follow-ups, local product discovery, demand summaries and network intelligence. Then graduate from read-only work to reversible housekeeping and, later, mandate-bound unattended actions. Keep each capability separately permissioned, tested, measurable and reversible; do not enable standing commercial authority until concurrent budget enforcement, payment evidence, fulfilment handoffs, exception recovery and mandate revocation have been proven.

## 11. Release and scope gates

The current `docs/MASTER_CHECKLIST.md` still states that the execution freeze remains in force. PR #372 reports that the OpenNext cookie/middleware P0 and production runtime-role privilege review were completed, but the checklist still records outstanding release/recovery work, including:

- approved encrypted off-site production backup and isolated restore drill;
- physical-device QR, call and WhatsApp checks;
- confirmation of feedback notification delivery;
- legacy thumbnail/backfill decision;
- development toolchain advisory #132;
- deferred seller phone-verification lifecycle;
- bounded production reliability/telemetry review.

This document does not clear those gates. Do not merge a new runtime, run production migrations, provision spend-bearing secrets or activate an agent because this audit exists. Update the checklist only when the relevant evidence is available.

## 12. Acceptance criteria for calling Hermes integrated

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
11. Hermes task receipts, audit, runtime version, terminal status, mandate ID/version, authority level and budget effects are inspectable.
12. Disabling Hermes returns Mudaala to its existing working deterministic behavior without blocking browse, shop management, inventory or notifications.

## 13. Final architecture decision

**Integrate Nous Hermes Agent as a replaceable, isolated reasoning backend behind Mudaala's own Hermes control plane. Keep Mudaala's commerce services, records, permissions, deterministic modules, Growth Coach and notification lifecycle authoritative. Make owner-approved, revocable mandates the source of standing authority for future unattended work.**

The first customer-visible benefit should be one simple experience—“Help me restock from my suppliers”—not a new AI cockpit. Begin with explicit confirmation and evidence-rich execution; graduate to unattended operation only for actions a business has specifically authorised and Mudaala can enforce, reconcile and recover. The broad network intelligence vision remains the direction, built through small workflows that protect the buyer, retailer and supplier equally.
