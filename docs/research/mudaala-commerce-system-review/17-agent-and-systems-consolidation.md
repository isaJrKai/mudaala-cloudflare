# 17 — Agent and Systems Consolidation

**Review date:** 11 December 2026 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Baseline:** `main` at `b9466a55c3d792b046fa50ce1735da1736340cf8`  
**Purpose:** Reconcile the existing agent/orchestration work against Mudaala's current business systems and establish one safe path forward.  
**Status:** Read-only architecture decision and documentation. Not implementation approval.

## 1. Decision

Mudaala is building connected business and commerce systems. Agents are optional operators that may help people use those systems; they are not the product, the source of truth, or a replacement for business workflows.

The current application remains authoritative for identity, ownership, products, stock, enquiries, sales, supplier relationships, payments evidence, trust decisions and all other commercial state. A future orchestration layer may coordinate work across those systems. A replaceable reasoning runtime may help with language understanding and multi-step analysis. Neither layer may independently create commercial truth or bypass the domain service that owns a state change.

**Consolidation decision:** Do not merge PR #345 and PR #379, or either stacked PR family, wholesale. Reconstruct one implementation branch from current `main`, preserving selected, reviewed components from both histories. Port the tenant-scoped lifecycle correction from #343 before any Hermes runtime is enabled. Rebuild application adapters against current route and component contracts. Keep all production flags off and all deployment work gated.

This document supersedes any interpretation of earlier “Commerce Intelligence” or “Hermes” plans that makes model count, agent autonomy or AI readiness the main product objective.

## 2. What current main contains

The current `main` tree has no `intelligence/` service directory. The earlier intelligence gateway, Python Hermes control plane, Hermes Postgres task store and Nous runtime are not part of the current application runtime.

Current, materially relevant capabilities include:

- Telegram's Groq-backed conversational support assistant. It receives bounded message history and limited, read-only shop context. It does not have general live-catalogue, stock, database or commerce-write tools.
- Deterministic Telegram commands and controlled merchant workflows for supported listing, enquiry and account actions.
- Merchant Growth Coach rules and notification scheduling. This is a deterministic recommendation and delivery system, not a general-purpose model agent.
- Telegram intake sessions that collect text and references to media/location evidence in encrypted, owner-bound temporary drafts. The intake does not download, transcribe, extract, verify or publish the submitted materials.
- Image moderation as a separate external-provider service within the existing media safety pipeline.
- The current domain systems documented in the system inventory: identity, merchant identity, catalogue, product/stock records, discovery, buyer relationships, conversations, sales evidence, wholesale relationships, analytics, notifications and trust/safety.

Sources: [system inventory](./01-system-inventory.md), [end-to-end workflows](./02-end-to-end-workflows.md), [Telegram intelligence foundation](../../TELEGRAM_INTELLIGENCE_FOUNDATION.md), [Hermes integration audit](../../HERMES_MUDAALA_INTEGRATION.md).

A passing test for one of these current capabilities does not establish that the separate Nous Hermes runtime exists or is operating.

## 3. Reconciliation of the open implementation work

The relevant PRs were inspected at their current recorded heads and compared with current `main` on 11 December 2026.

| PR | Scope | State at review | Reconciliation finding |
|---|---|---|---|
| [#345](https://github.com/isaJrKai/mudaala-cloudflare/pull/345) | Shared contracts, deterministic modules, gateway, Python task control plane, jobs/outbox and architecture documents | Open draft; 117 changed files; 29 commits ahead and 219 behind current main; merge state dirty | Useful foundation and governance material, but too stale to merge as a branch |
| [#343](https://github.com/isaJrKai/mudaala-cloudflare/pull/343) | Tenant-scoped lifecycle-save correction on top of #345 | Open; stacked on #345 | Preserve its ownership correction; it cannot be merged independently of its foundation |
| [#344](https://github.com/isaJrKai/mudaala-cloudflare/pull/344) | Seller-performance and search-discovery adapters | Open draft; 36 changed files; stacked on #343 | Rebuild the adapters against current analytics/search routes and components |
| [#379](https://github.com/isaJrKai/mudaala-cloudflare/pull/379) | NousResearch Hermes runtime adapter, MCP bridge, platform/merchant read tools and app client | Open draft; 134 changed files; 139 commits ahead and 203 behind current main; merge state dirty | Best source for the separate runtime integration, but not a safe standalone base |
| [#384](https://github.com/isaJrKai/mudaala-cloudflare/pull/384) | Read-only supplier-restock analysis on top of #379 | Open draft; 24 changed files; stacked on #379 | Preserve as the first candidate business workflow, subject to current-main security review |
| [#386](https://github.com/isaJrKai/mudaala-cloudflare/pull/386) | Isolated Oracle/Docker staging deployment definition | Open draft; 10 changed files; stacked on #384 | Deployment template only; the PR states that no OCI resources were provisioned |

### The two foundations overlap but are not interchangeable

PR #345 and #379 touch 102 of the same 117/134 file paths. A sample comparison found identical shared contract envelope, module registry and MCI-01 engine files. However, gateway authentication and Hermes server/Postgres-store files differ. This is not simply one branch being a newer copy of the other.

The important security difference is the lifecycle-save path:

- PR #343 changes ordinary lifecycle saves to use the restricted tenant connection, makes the submitted owner immutable during lifecycle updates, and includes the expected owner in the update predicate.
- The inspected #379 Postgres store still routes `save()` through `self._infra`, updates `submitted_by` from the task record and predicates the update on task ID alone. Its comments describe owner context, but this is not equivalent to the #343 correction.

Therefore, the #379 runtime code must not be accepted as a complete security foundation without porting and independently testing the #343 ownership guarantees. The same rule applies to the corresponding execution-result save path and every other state-changing task lifecycle operation.

### Current-main drift

The branches were created from older history. The base of #345 is 219 commits behind current main; the base of #379 is 203 commits behind. Relevant current-main files have also moved. In particular, #344 changes the seller analytics route and Business Insights panel, while current main has since changed those files; #379 also changes the Business Insights panel. Both stacks modify shared root configuration such as `.env.example` and `package.json`.

A clean merge indicator on a downstream stacked PR does not mean it can be merged into current main. Its base is another unmerged branch.

### Test and review evidence

The recorded exact-head checks are historical, not current-main acceptance:

- #343: TypeScript and Python checks passed.
- #344: TypeScript and Python checks passed.
- #345: TypeScript and Python checks passed; full repository validation failed during the Worker build because email-reset routes could not resolve `@/lib/email-auth`.
- #379: TypeScript and Python checks passed; full repository validation failed in the Business Insights browser journey when a wait-for-response operation found that the browser context had closed.
- #384 and #386: their recorded TypeScript and Python checks passed.

No submitted GitHub review approvals were present for #343, #345, #379 or #384 at inspection. Draft PRs also carry automated review-skipped notices. These results do not replace a fresh rebase, independent review and full exact-head validation.

## 4. What to preserve

The following work contains useful design or implementation material. Preserve it selectively, not as a wholesale branch merge.

| Work | Preserve | Recheck before reuse |
|---|---|---|
| Contracts and module schemas | Versioned inputs/outputs, bounded payloads, explicit task types and provenance | Remove concepts that duplicate an existing domain contract; use current domain vocabulary |
| Deterministic modules | Search interpretation, retrieval planning, relevance, diversity and merchant performance analysis | Re-evaluate against current taxonomy, prices, search measurements and real candidate selection |
| Task control plane | Task lifecycle, idempotency, budgets, retries, dead-letter handling, cancellation, receipts and audit | Tenant-scoped reads/writes, race conditions, recovery and restricted-role database behaviour |
| Gateway | HMAC caller authentication, nonce replay protection, request bounds and task allowlists | Decide whether a separate Worker is operationally necessary for the first real workflow |
| Nous runtime adapter | Replaceable backend, pinned external runtime, restricted MCP exposure | Exact tool allowlist, runtime isolation, current API contracts, service identity and operational ownership |
| Merchant-performance tool | Session-derived, owner-scoped, read-only capability pattern | Rebuild its app adapter against current analytics contract; do not expose unrelated seller/customer data |
| Supplier-restock workflow | Read-only comparison of retailer inventory with accepted supplier terms and allowed products | Current stock/product records, partnership state, accepted terms, capability expiry, no cost-price leakage and owner-only result access |
| Oracle staging template | Private service topology and separate task/audit database concept | Resource availability, backups, monitoring, operator ownership and staging-only origin/secrets |

The 40-module register is a capability inventory, not an agent roster or a commitment to build 40 agents. A capability may be a deterministic rule, calculation, control, workflow or optional model-assisted step. Each must have a real business purpose and a domain owner.

## 5. Consolidated architecture rule

Use one connected system with these responsibilities:

1. **Experience adapters** — web, Telegram, WhatsApp and future channels collect requests and show progress. They do not create parallel business records.
2. **Domain systems** — sales, customer relationships, catalogue, inventory, procurement, finance, marketing, fulfilment, management and trust/safety own their records, validations and state transitions.
3. **Shared execution coordination** — accepts bounded work, resolves the trusted actor and scope, schedules/retries tasks, enforces budgets, records receipts and supports cancellation/recovery.
4. **Optional reasoning backend** — helps interpret or plan a task. It is replaceable and untrusted. It has no direct database, shell, payment, account-admin or unrestricted network authority.
5. **Shared evidence and audit history** — records the business events, source evidence, authority, approvals, state transitions and outcomes needed by the systems.

The existing Mudaala application remains the system of record. Agents call narrow server-side capabilities, and those capabilities call the same domain services used by ordinary application workflows. Do not create a second product database, stock ledger, inbox, supplier relationship store or customer record to serve an agent.

### Identity and permissions

Until the first-class Business/BusinessMembership model is implemented and proven, the integration must use the current authenticated owner scope. It must not pretend that a user ID is already a fully scoped business identity or accept a business/owner ID supplied by an agent as authority.

For every task and tool call, the application must derive the actor from authenticated service identity and the user's current session/mandate, then re-check the permitted owner, business, relationship, object, state and fields. Task ownership at creation does not grant perpetual permission.

### Authority

- **Observe:** read only the records required for the task.
- **Analyse:** calculate and explain from those records.
- **Prepare:** create an inert draft or recommendation.
- **Request:** ask an authorised person to approve a proposed change.
- **Execute:** call one narrowly scoped domain transition after authorisation is checked again.

Supplier restock should remain read-only at first. No agent-created purchase order, supplier message, stock adjustment, payment, credit decision or notification is authorised by this consolidation decision. Human approval must be explicit and recorded before any future consequential action.

### Technology boundary

Keep Mudaala's existing TypeScript/Next.js/Cloudflare application and PostgreSQL/Prisma domain services as the business core. Keep the system modular rather than creating one microservice per business department. A separate long-running Nous container is optional infrastructure for tasks that genuinely require reasoning; it must never run inside the commerce Worker or be required for Browse, sales recording or core merchant operations.

## 6. Recommended reconstruction sequence

1. **Fresh base:** create a new implementation branch from the then-current `main`. Do not rebase or merge the old PR stacks in place.
2. **Foundation:** select one canonical version of the task contracts, gateway, control plane, durable storage and audit model. Port #343's tenant-scoped lifecycle correction first. Remove duplicate or superseded implementations.
3. **Security and recovery:** test owner isolation, immutable task ownership, RLS under restricted roles, replay prevention, idempotency, concurrent saves/cancellation, worker leases, stale-task recovery, retry classification, dead letters and append-only audit.
4. **Deterministic application connections:** adapt merchant performance and discovery to current main. Keep the existing local behaviours available; an unavailable optional service must not break core commerce.
5. **One real business workflow:** adapt #384's read-only supplier-restock analysis using only current retailer inventory and accepted partnership terms. Keep results private to the requesting retailer. Do not create orders.
6. **Staging only:** commission the isolated runtime using synthetic data and staging application credentials. Verify the full request → task → tool → result path, outage behaviour, monitoring, recovery and cost limits.
7. **Human review and release gates:** independent security review, full current-main CI, physical merchant/browser tests and explicit release approval before any production flag, migration or deployment is considered.

## 7. Acceptance gates

A component is not “implemented” merely because its files exist or unit tests pass. Each increment must demonstrate:

- exact current-main commit and complete changed-file inventory;
- passing type, unit, integration, Worker build and relevant browser/API tests on the exact head;
- restricted database-role tests proving tenant isolation and immutable task ownership;
- safe behaviour under duplicate delivery, concurrent requests, provider timeout, worker restart and partial failure;
- proof that no agent bypasses the owning domain service or writes outside its stated capability;
- durable task/result/audit evidence with traceable actor, scope, skill, policy version and outcome;
- feature flags off by default and a working non-agent/manual fallback;
- staging tests using synthetic or explicitly consented data only.

## 8. Current boundary and next authorised slice

This consolidation is documentation and architecture work only. The current Mudaala release/recovery freeze remains in force. No production migrations, secrets, feature flags, data, services or deployments are authorised here. The older PRs remain open and untouched.

The next implementation slice, after the freeze gates permit it, is **reconstruct the minimal durable coordination foundation and prove tenant-safe task lifecycle behaviour**. It is not “deploy an AI agent”. The supplier-restock workflow follows only after that foundation is secure and connected to current Mudaala stock and wholesale records.

## Sources

- [Current main baseline](https://github.com/isaJrKai/mudaala-cloudflare/commit/b9466a55c3d792b046fa50ce1735da1736340cf8)
- [#343 lifecycle ownership correction](https://github.com/isaJrKai/mudaala-cloudflare/pull/343)
- [#344 current analytics/discovery adapter proposal](https://github.com/isaJrKai/mudaala-cloudflare/pull/344)
- [#345 original foundation](https://github.com/isaJrKai/mudaala-cloudflare/pull/345)
- [#379 Nous runtime integration](https://github.com/isaJrKai/mudaala-cloudflare/pull/379)
- [#384 read-only supplier restock workflow](https://github.com/isaJrKai/mudaala-cloudflare/pull/384)
- [#386 isolated staging deployment template](https://github.com/isaJrKai/mudaala-cloudflare/pull/386)
- [Mudaala business operating system](../../commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md)
- [Hermes application integration audit](../../HERMES_MUDAALA_INTEGRATION.md)
- [Commerce system inventory](./01-system-inventory.md)
- [Connected workflow review](./02-end-to-end-workflows.md)
