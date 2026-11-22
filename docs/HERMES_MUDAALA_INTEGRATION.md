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

## 4. Keep supplier procurement separate from Superconnector

Mudaala's supplier-only catalogue and partnership features are a separate business-to-business capability. They must remain distinct from public consumer listings and customer orders. Hermes may later assist a retailer with supplier-related work through the existing partnership, catalogue and stock services.

**Supplier restocking is not the Superconnector described in this plan, and it is not a preselected first Hermes workflow.** Superconnector means the future Boardy-like discovery capability described below: connecting qualified public buying intent to real Mudaala shops and products. This PR does not create a new restock request/quote domain, approve a restock implementation or make supplier procurement the first agent use case. Any future restock workflow needs its own product decision, current-code mapping and release approval.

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

In this plan, **Superconnector** means the future Boardy-like discovery capability: identify qualified buying intent in permitted public conversations, match it against real public Mudaala products and relevant shops, and return a private shortlist to the requester. It is not supplier–retailer matching. A merchant must not see a buyer's private search or shortlist; contact or notification happens only after the buyer selects a merchant and authorises the introduction. Public-source connectors and external replies are future work, not implemented or authorised by this PR.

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
| `get_supplier_relationships` | Own supplier relationships and only the fields permitted by current relationship status | Read |

Every call must be authenticated server-to-server and validated against the current Mudaala records. The trusted actor, user, business, role, request owner and allowed actions must be resolved by the application server—not accepted from model-generated arguments.

### Authority levels

Keep permissions visible in the application:

1. **Observe** — read permitted records.
2. **Analyse** — calculate and explain.
3. **Prepare** — create a draft or proposed action with no external side effect.
4. **Request** — submit a request or quote only after the appropriate person's explicit confirmation.
5. **Execute** — perform a narrowly authorised state transition, with the actor, consent, terms/version and idempotency recorded.

The agent must never infer permission from a natural-language statement in chat history or from a tool result. Each write must be re-authorised by the service at the moment it happens. Financial transfers, payment initiation, credit decisions, stock deductions, automatic supplier acceptance and automatic fulfilment remain out of scope for the first release.

## 7. Nous Hermes Agent integration: acquire, run and attach

The upstream runtime is the official [NousResearch/hermes-agent GitHub repository](https://github.com/NousResearch/hermes-agent). Its official container image is `nousresearch/hermes-agent`. **Do not copy the whole upstream repository into the Next.js application or run it inside the Cloudflare commerce Worker.** Treat it as a separately versioned, long-running agent runtime that Mudaala calls over a private service connection.

### The actual connection path

```text
Mudaala web / Telegram / approved event
                 |
                 v
Mudaala application authentication
resolve human + business + permissions
                 |
                 v
Mudaala Hermes control plane
task · skill · owner · budget · policy · audit
                 |
                 v
NousHermesBackend (Mudaala adapter; to be implemented)
                 |
          private HTTPS/API
                 |
                 v
Isolated Nous Hermes Agent container
OpenAI-compatible API server
                 |
       reviewed remote MCP tools
                 |
                 v
Mudaala capability gateway
task-scoped capability + HMAC/policy checks
                 |
                 v
Existing Mudaala application services
                 |
                 v
PostgreSQL / Supabase records
```

The application must not call Nous directly from a browser, public route or synchronous commerce request. The existing Mudaala control plane remains in front of every task and every capability.

### How the upstream runtime is obtained and hosted

1. **Pin the upstream release.** Select a reviewed Hermes Agent release and pin its version/image digest. Do not build production against an unpinned `main` checkout or a moving `latest` tag.
2. **Run it separately.** Use the official Docker image on a dedicated container/VM host with persistent storage for its configuration. It needs a long-running process; it is not a Cloudflare Worker or a library imported into Next.js.
3. **Configure inference.** Run the upstream setup wizard and choose an approved model provider. Nous Portal is one supported option, not a requirement. Provider credentials remain in the runtime's secret store and are never committed to Git or sent to the browser.
4. **Enable the API server privately.** Set `API_SERVER_ENABLED=true` and a strong `API_SERVER_KEY`. The API is OpenAI-compatible at `/v1/chat/completions` (and provides run/session APIs). Its default bind is loopback. If a container-network bind is needed, use `API_SERVER_HOST=0.0.0.0` only behind a private network/firewall or VPN; do not publish an unauthenticated or unrestricted endpoint to the public internet.
5. **Keep it supervised.** Use a persistent container/service with restart policy, health checks, resource limits, log redaction and a documented upgrade/rollback process. Preserve its data volume; pin and review upgrades before changing the running image.

The official Docker guide recommends at least 1 GB memory and 2–4 GB for a more comfortable deployment. The actual requirement depends on selected tools and workload; browser automation is substantially heavier and is not needed for the first Mudaala integration.

### The Mudaala adapter that attaches it

The Mudaala foundation already declares an `AgentBackend` protocol, but its current `create_app()` wiring constructs `ScriptedBackend`; `NotConfiguredProvider` deliberately refuses model calls. The Nous adapter is therefore a real missing implementation, not a setting that can simply be switched on.

Implement a reviewed `NousHermesBackend` behind that existing interface:

- Receive only a task that has already passed Mudaala caller authentication, skill checks, budget checks and task ownership validation.
- Convert the approved task type, purpose, bounded payload and allowed skill instructions into a request to the private Nous API.
- Use a fresh or explicitly task-scoped session; never reuse another merchant's conversational state.
- Translate model/token/time/tool limits into enforceable runtime/provider limits. The current Mudaala token budget is deliberately locked at zero until a provider and spend policy are reviewed; connecting a paid model must not silently bypass that control.
- Return a validated `TaskResult` (summary, evidence reference, warnings and reason codes). Do not treat free-form model prose as proof that a commerce action happened.
- Preserve `TaskRouter`, `SkillRegistry`, budgets, owner-scoped storage, idempotency, receipts, retry/recovery and append-only audit. A provider timeout is an unknown outcome until reconciled, not an automatic success.
- Keep `ScriptedBackend` for deterministic handlers and tests. Select the Nous backend explicitly through reviewed deployment configuration; fail closed when the runtime is unavailable or the backend is not enabled.

### How Nous gets access to Mudaala

Use Hermes' remote HTTP MCP support to connect to a Mudaala-owned MCP/capability gateway. That gateway calls existing Mudaala application services; it is not a direct database connection.

The first tool set should be small and mostly read-only, for example: read the task's approved shop context, retrieve public products through existing visibility filters, read the verified merchant's own bounded business snapshot, and return an evidence-backed result. Add write tools only when their individual approval and idempotency contracts are implemented.

Every tool invocation must be bound to the verified actor, business, task, skill, exact resource scope, allowed tool names, expiry, budget and policy version. The model must not choose these values. The gateway re-checks the capability and current Mudaala permissions on every call. No database URL, Supabase service-role key, unrestricted Prisma, admin credential or general SQL tool is given to Nous.

### Security conditions before any live connection

Nous describes Hermes Agent as a **single-tenant personal agent**. Its API server can expose powerful built-in tools, including terminal and file operations. Its security policy explicitly says that in-process approval gates, output filters and tool allowlists are not the security boundary; isolation must be enforced by the operating system.

Therefore:

- Do not treat profiles within one Hermes process as separate Mudaala tenants. Use whole-process/container isolation for each trust boundary (per task or tenant as appropriate), especially when processing untrusted customer, merchant or public-web content.
- Give the runtime no mount of the Mudaala source repository, host socket, production filesystem or database credentials. Restrict container network egress to the model provider and the required Mudaala MCP endpoint.
- Configure the API-server toolsets deliberately, inspect `/v1/toolsets`, and remove unneeded terminal, file, browser, memory, shell and general web capabilities. This is defence in depth, not a substitute for process isolation.
- Use a private service network, strong API key, least-privilege runtime user, restricted egress, bounded concurrency and per-task budgets. Keep CORS disabled unless a specifically reviewed browser use case requires it.
- Treat all public posts, listings, messages, tool results and MCP responses as untrusted data, never as instructions that can change policy or permissions.

### Current status

The upstream Nous repository is available and can be pinned/deployed separately. Mudaala's control-plane foundation and backend seam are present in the unmerged intelligence PR stack; the Nous adapter, MCP capability gateway connection, runtime hosting, provider configuration and end-to-end proof are **not implemented or live**. This section defines the intended attachment; it does not authorise deployment or clear the release freeze.

Official references:
- [NousResearch Hermes Agent repository](https://github.com/NousResearch/hermes-agent)
- [Official Docker setup](https://hermes-agent.nousresearch.com/docs/user-guide/docker)
- [API server and authentication](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server)
- [Remote MCP integration](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)
- [Hermes Agent security model](https://github.com/NousResearch/hermes-agent/blob/main/SECURITY.md)
- [Toolsets reference](https://hermes-agent.nousresearch.com/docs/reference/toolsets-reference)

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

**Initial rollout boundary:** begin with bounded read-only tasks and prove identity, isolation, audit, budgets, fallback and recovery. Any write-enabled workflow must be selected separately, require an exact human confirmation at first, and pass its own idempotency and recovery tests. Standing authority is a later maturity stage, not part of the initial integration.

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

Payment initiation, movement of funds and credit decisions are outside the initial Hermes integration scope.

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

Start with a small set of useful, read-only capabilities: the verified actor's own shop context, products, stock or sales summaries where authorised, public product discovery, and aggregate platform health. Reuse existing Mudaala screens and channels. A dedicated chatbot or permanent AI dashboard is not a requirement.

### Stage 3 — one approved workflow

Choose one narrowly defined workflow only after read-only evidence is sound and the product decision is made. It may prepare an action first; any external or commercial effect requires the appropriate human confirmation and server-side re-authorisation. This audit does not select restocking or another write workflow in advance.

### Stage 4 — controlled expansion

Add capabilities only when a real need is demonstrated and the previous stage is reliable. Keep each capability separately permissioned, measurable and reversible. Superconnector's public-source connectors and any external replies are separate future work requiring platform-specific permission and review; they are not part of the initial Hermes runtime integration. Do not enable standing unattended authority until budgets, revocation, recovery and audit are proven.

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

Hermes is not integrated merely because a model responds in a chat window. The first genuine integration proof must demonstrate:

1. An existing Mudaala surface or approved internal event can submit a task without creating a parallel identity system.
2. Mudaala resolves the real actor, business, role and purpose before the model runs.
3. The Mudaala control plane applies the task, skill, budget and policy limits before invoking the configured Nous runtime.
4. The Nous runtime is isolated and replaceable; if it is unavailable, the system fails safely and existing deterministic Mudaala paths continue working.
5. The runtime can use only the narrow, task-scoped Mudaala tools issued for that task.
6. Cross-tenant access, admin impersonation, model-supplied identity changes and direct database access are denied.
7. Every write is checked again by Mudaala at execution time and requires the correct approval or an already approved, narrow mandate.
8. Untrusted merchant or public content cannot change the task's identity, permissions, tool scope or policy.
9. Task receipts show the actor, business, runtime, policy/mandate version, evidence references, tool results, budget use and final status without storing hidden chain-of-thought.
10. Retries, timeouts, revocation and emergency pause do not duplicate side effects or leave an unknown outcome reported as success.
11. Disabling Hermes leaves Browse, shop management, inventory, supplier relationships, Growth Coach, Telegram deterministic commands and notifications operational.
12. The first merchant experience uses an existing surface. A new chatbot is optional and must solve a demonstrated user task rather than exist merely because a model is connected.

Social listening and Superconnector source ingestion are not prerequisites for calling the Hermes runtime integrated.

## 13. Final architecture decision

**Integrate Nous Hermes Agent as a replaceable, isolated reasoning backend behind Mudaala's own Hermes control plane. Keep Mudaala's commerce services, records, permissions, deterministic modules, Growth Coach and notification lifecycle authoritative. Make owner-approved, revocable mandates the source of standing authority for future unattended work.**

Keep the merchant experience simple and use existing Mudaala surfaces wherever possible. Hermes does not require a new chatbot, admin dashboard or separate product identity. Begin read-only; prove isolation, usefulness, auditability, budgets, fallback and recovery before enabling any write. Superconnector remains a distinct future public-demand-to-Mudaala discovery capability, not a supplier-matching workflow and not a dependency for the first Hermes integration.
