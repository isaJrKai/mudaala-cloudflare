# Hermes Operations & Governance

**Status:** Proposed architecture; documentation only  
**Applies to:** Mudaala-owned Hermes control plane and any isolated NousResearch Hermes Agent runtime  
**Decision:** Hermes receives broad, policy-filtered operational awareness but never administrator identity, administrator sessions, or administrator authority.

## 1. Governing principle

Hermes is an operational intelligence and coordination system, not a platform administrator.

It may observe, correlate, analyse, prepare and execute narrowly authorised business workflows. It must not own Mudaala, administer its users, elevate its own permissions, or bypass the application services that enforce Mudaala's rules.

The LLM is an untrusted planner. It can misunderstand, hallucinate, follow malicious instructions embedded in content, or propose unsafe actions. Security and authority must be enforced by deterministic Mudaala services outside the model.

## 2. Separate identity and control boundary

Hermes must have a dedicated non-human service identity. It must never:

- Sign into the admin account or use an administrator's browser session, cookies, password, recovery method or personal API token.
- Impersonate an administrator or merchant.
- Call unrestricted admin APIs or use an administrator-scoped Supabase, Prisma, SQL or Cloudflare credential.
- Grant, modify or approve its own capabilities, mandates, role, policy, budget ceiling or audit retention.
- Disable audit, monitoring, security checks, release gates or emergency controls.
- Change ownership, platform configuration, secrets, billing/payment controls, authentication policy, RLS, database schema or production infrastructure.

The administrator dashboard remains a human governance surface. Hermes must not be embedded as an administrator session or receive the dashboard's authority.

Hermes may have a separate **Operations & Governance** interface. It shows the administrator what Hermes can observe and do, its active mandates, recent decisions, evidence, costs, failures and pending approvals. Humans control policy and emergency actions there. The interface must not silently become a second unrestricted admin dashboard.

## 3. Visibility model: broad awareness, minimum necessary detail

Default monitoring should be aggregate and privacy-preserving. Individual merchant or customer records may be retrieved only through a task-scoped, authorised investigation with a recorded purpose.

### Operational domains

| Domain | Default visibility | Individual detail |
|---|---|---|
| Merchant onboarding and activation | Counts, rates, stage bottlenecks, failure reasons | Only for an authorised support or merchant-owned task |
| Listings and catalogue quality | Counts, publication failures, category/region gaps | Public listing data; owner records only within that owner's task |
| Buyer discovery | Aggregated demand, search quality and unmet demand | Buyer's own current search; no other users' private searches or shortlists |
| Supplier programmes | Aggregate programme health and response times | Supplier/retailer relationship participants only |
| Superconnector / public demand discovery | Privacy-thresholded counts of qualified demand and product/category/area matches | The requester's own shortlist only; no other buyer searches. A merchant receives details only after the buyer selects and authorises contact. |
| Stock, sales and enquiries | Aggregated and appropriately thresholded trends | Merchant's own records when authenticated and task-scoped |
| Notifications | Delivery rates, failures, latency and aggregate engagement | Recipient-level delivery details only for authorised diagnostics |
| Platform reliability | Service health, latency, error classes, queue age, bounded traces | Redacted request diagnostics; no session secrets or unnecessary payloads |
| Security | Aggregate abuse patterns, failed auth, permission denials and alert metadata | Restricted, redacted event evidence for a specific security investigation |
| Finance and billing | Approved aggregate operational metrics only | No payment credentials, bank details, secrets or authority to move money |

Aggregates must not become a side channel that reveals a particular merchant's sales, prices, customers or negotiations. Apply minimum cohort thresholds, suppression for small groups, purpose limitation and query budgets. Do not expose raw event streams to the model when a bounded metric or redacted explanation is sufficient.

### Sensitive data excluded from model context

Never provide passwords, session cookies, API keys, service-role keys, database connection strings, recovery codes, payment credentials, full authentication tokens, private signing keys or unredacted secrets.

Do not provide full customer contact details, private messages, precise location history, identity documents or private commercial terms unless a specific task genuinely requires a narrowly selected field and the requesting actor is entitled to it. Prefer redacted or purpose-built summaries.

## 4. Authority levels

Capabilities are granted by the Mudaala policy engine, never by the model.

1. **Observe** — retrieve permitted snapshots, metrics and records.
2. **Analyse** — calculate, compare and explain using retrieved evidence.
3. **Prepare** — create drafts, plans, proposed messages, quote drafts or action previews without external side effects.
4. **Request** — submit a defined request only after the correct human explicitly confirms the exact action.
5. **Execute under mandate** — carry out a narrow, repeatable action only when a human has previously approved a matching, active mandate and every runtime policy check passes.

A mandate must bind:
- Human principal who granted it and the verified business/tenant.
- Exact action family and permitted capability/tool identifiers.
- Resource scope (for example, one shop, one supplier relationship or one notification category).
- Limits such as quantity, frequency, recipient, amount where relevant, and daily/monthly budget.
- Start time, expiry, revocation state and policy version.
- Whether external communication is permitted and to whom.
- Exception and escalation conditions.

Every write is re-authorised at execution time. A mandate is not a blanket permission and does not override current business state, consent, partnership status, quote version, account suspension or application-level rules. Changes to scope require a new human approval. The agent cannot renew or widen its own mandate.

## 5. Action policy

| Action | Default policy |
|---|---|
| Read own merchant records | Allowed only for the verified merchant's task |
| Read public listings and public seller details | Allowed under public visibility rules |
| Read platform aggregate health | Allowed through redacted metrics |
| Inspect an individual merchant for support | Requires a specific authorised support case and purpose |
| Prepare an introduction, enquiry reply, quote or restock request | Draft only |
| Send an introduction or message | Explicit approval for exact recipient and content, unless a separately approved narrow mandate covers that exact class |
| Submit restock request or supplier quote | Explicit participant confirmation; enforce current relationship and terms |
| Accept a quote or supplier terms | Human action only in initial releases |
| Record stock received | Human-confirmed physical receipt; no inference from chat or supplier status |
| Publish, edit or delete listings | Owner confirmation; no broad unattended permission initially |
| Change roles, access, account status or ownership | Never available to Hermes |
| Moderate, suspend or ban users | Never automatic; separate human-led moderation workflow only |
| Payments, transfers, credit, refunds or financial commitments | No capability in initial architecture |
| Secrets, RLS, schema, production infrastructure, deployment or release gates | No capability |
| Alter or delete audit evidence | Never available to Hermes |

High-impact actions remain human-only even if the model is confident or a mandate exists. Confidence scores are not authorisation.

## 6. Separate capability gateway

The Mudaala control plane issues short-lived task capabilities. Each capability must be bound to:

- Authenticated actor and verified business/tenant.
- Task ID and purpose.
- Allowed tool names and exact resource scope.
- Authority level and required approval state.
- Budget, rate limit, expiry and idempotency key.
- Policy version and trace/audit correlation ID.

The gateway resolves identity and role from trusted Mudaala authentication and current database state. It rejects model-supplied tenant IDs, actor IDs, roles, permissions, arbitrary URLs, SQL, file paths and unbounded queries.

All writes call existing Mudaala application services. Hermes receives no direct database connection, generic Prisma client, Supabase service key, shell, unrestricted filesystem, browser, email or arbitrary network access.

The Nous runtime must be isolated at the process/container/VM boundary appropriate to the threat model. Do not share one unrestricted personal-agent process across merchants. A tool allowlist inside an LLM process is not sufficient containment. The first runtime should expose only the reviewed Mudaala MCP tools required by the current task.

The upstream Nous API server is an OpenAI-compatible service, not a tenant-aware Mudaala policy engine. It can expose terminal and file tools, and its own security model defines Hermes Agent as single-tenant. Do not expose its API directly to Mudaala browsers or treat a shared API key, profile name, task prompt or in-process tool filter as tenant isolation. Mudaala calls it only from the control-plane backend over a private service network. The runtime receives only a task-scoped capability for the Mudaala MCP gateway; OS-level isolation and restricted network/filesystem access remain mandatory.

## 7. Operations & Governance interface

A separate, human-only governance surface should provide:

- **Visibility policy:** domains monitored, aggregate thresholds, redaction and restricted investigation rules.
- **Capabilities:** tool allowlists, read/write levels, resource scopes and disabled capabilities.
- **Mandates:** issuer, purpose, scope, limits, expiry, approval record and revocation.
- **Approvals:** exact proposed action, recipient/resource, content or terms version, evidence and consequences.
- **Activity ledger:** observed signal, retrieved evidence references, model proposal, policy decision, approval, tool call, result and external side effect.
- **Health:** queue age, task success/failure, retries, dead letters, provider availability and latency.
- **Cost controls:** per-task and per-tenant token/tool budgets, rate limits, daily/monthly caps and kill thresholds.
- **Emergency controls:** pause all new tasks, pause a capability, revoke a mandate, terminate active runs and switch to deterministic/non-agent fallback.
- **Policy changes:** human-only, versioned, reviewed and auditable.

Do not expose hidden chain-of-thought. Store concise decision summaries, structured tool inputs/outputs, evidence references, policy outcomes and execution receipts instead.

The governance interface itself must be protected by normal human admin authentication, MFA where available, CSRF protection, role checks and audit. Hermes cannot authenticate to or operate this interface.

## 8. Proactive monitoring and event handling

Hermes may react to approved, bounded operational signals such as:

- Onboarding drop-off and repeated publication failures.
- Product availability and category/region supply gaps.
- Supplier response delays and partnership bottlenecks.
- Unanswered enquiries and stalled authorised introductions.
- Notification delivery degradation.
- Queue backlogs, service latency and error-rate anomalies.
- Aggregated demand patterns and merchant growth opportunities.

Use transactional outbox events and durable dispatch. Events are hints to re-read authoritative state; an event does not grant permission or prove the underlying state is still current. No model call belongs in a synchronous commerce request.

Each proactive task must have a defined purpose, data scope, frequency, budget, retention policy and escalation route. Avoid indefinite polling, broad collection of personal activity, and creating a second Growth Coach scheduler. Reuse existing deterministic Growth Coach and notification lifecycles.

## 9. Prompt injection and untrusted data

Treat product descriptions, shop names, supplier terms, customer messages, uploaded documents, web pages, search results, tool outputs and event payloads as untrusted data—not instructions.

The model cannot override system policy based on text it reads. Tool outputs are typed and validated. External content cannot request secrets, change tenant identity, approve actions or expand tool access. High-risk actions require server-side policy checks and, where specified, a human approval bound to the exact action digest/version.

## 10. Audit and incident response

For every task, record:
- Requesting actor, verified tenant, channel and task purpose.
- Policy and mandate versions evaluated.
- Data sources/capabilities used and redaction class.
- Model/provider identifier, model version where available, token/tool budget and duration.
- Structured proposed action and evidence references.
- Approval identity, timestamp and exact action digest where applicable.
- Tool calls, idempotency keys, results, retries and external side effects.
- Denials, timeouts, cancellation, escalation and fallback outcome.

Receipts are append-only to the application role; Hermes cannot edit or delete them. Retention and access must follow Mudaala's approved privacy policy. Security investigations should use a separate restricted workflow and never turn into general surveillance.

If a task behaves unexpectedly: stop the relevant run, revoke its task capability, pause the affected tool if needed, preserve receipts, assess external side effects, and require human review before resuming.

## 11. Rollout gates

Do not activate broad monitoring or write authority merely because a model backend is connected.

1. **Design and inventory:** classify fields, events, tool scopes, retention and aggregate thresholds.
2. **Read-only shadow mode:** run on synthetic/staging data first; compare observations with deterministic metrics; no external effects.
3. **Limited production observation:** only after release/recovery gates are cleared, with aggregate-only domains and strict budgets.
4. **Prepare mode:** draft actions for one selected workflow; require human review.
5. **Confirmed writes:** enable one workflow at a time, with exact approval and idempotency tests.
6. **Standing mandates:** only after reliability, privacy, abuse, recovery and audit evidence demonstrates safe operation; narrow scope and short expiry first.

Every stage requires tenant-isolation tests, negative permission tests, prompt-injection tests, event replay/idempotency tests, privacy-leakage tests, budget enforcement, provider outage fallback, emergency pause/revocation and evidence that Mudaala's source-of-truth state remains correct.

## 12. Release-freeze compatibility

This document does not clear the current execution freeze in `docs/MASTER_CHECKLIST.md`. It does not authorise service code, schema changes, migrations, secrets, production data access, feature-flag activation or deployment.

Before runtime implementation, reconcile the Hermes foundation with current `main`, prove the combined stack on exact commit heads, and formally clear the outstanding release/recovery gates. Keep this governance design as the target architecture while that work is completed.
