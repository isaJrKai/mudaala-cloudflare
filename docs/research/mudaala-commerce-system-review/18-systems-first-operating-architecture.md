# 18 — Systems-First Operating Architecture

**Review date:** 11 December 2026 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Status:** Consolidated architecture direction. Documentation only; implementation requires separate release/security approval.

## 1. Governing principle

Mudaala is building systems.

The systems must support real commercial and operating work: sales, customer relationships, marketing, procurement, inventory, finance, fulfilment, management, trust and safety, and domain-specific operations. Their records and workflows are the product's substance.

An agent may help someone understand a situation, prepare work or carry out a narrowly authorised operation. A language model is optional infrastructure used only where it adds measurable value. AI readiness, number of agents and model sophistication are not product goals.

The right sequence is:

1. Understand the real business domain and how work is actually conducted.
2. Build its records, rules, workflows, controls, evidence and accountability.
3. Connect it to other systems without duplicating authoritative facts.
4. Add workflow automation and agents where they reduce real effort without weakening authority.
5. Preserve a manual path when an optional runtime is unavailable.

## 2. System ownership, not a collection of agents

Each business system owns its records, validations and state transitions. A supporting agent does not own a parallel copy.

| System | Example authoritative work |
|---|---|
| Sales | Enquiry progression, quote/acceptance where supported, recorded sale and commercial outcome |
| Customer relationships | Customer identity within permitted scope, interactions, service history and consent |
| Marketing | Campaigns, channels, spend, reach and attributed outcomes |
| Inventory | Business products, units, counts, stock movements and availability rules |
| Procurement | Supplier offers, requirements, quotations, purchase decisions and receipts |
| Finance | Invoices, receivables/payables, payment evidence, reconciliation and settlement |
| Fulfilment | Allocation, picking, dispatch, custody, delivery, returns and exceptions |
| Management | Plans, responsibilities, approvals, targets and operational review |
| Trust and safety | Evidence, verification, policy decisions, cases, appeals and audit |

These are system responsibilities, not a mandated list of separate apps or microservices. Several may remain modular domains inside the existing Mudaala application.

The design rule remains: **one business fact, one authoritative record, many useful experiences.** A sale should not be recreated to feed an agent. A stock level should not be copied into an agent database. A WhatsApp or Telegram channel should not establish a second customer or merchant identity.

## 3. Shared operating architecture

1. **Experience adapters** — web, Telegram, WhatsApp and future channels collect requests and show progress. They are not business-system owners.
2. **Domain services** — existing Mudaala services own commercial validation and state changes. The same service must be used whether an action starts in the web app, an external channel or a future agent.
3. **Execution coordination** — accepts bounded work, resolves trusted actor and scope, schedules/retries tasks, applies budgets, records receipts and supports cancellation/recovery.
4. **Optional reasoning backend** — interprets language or prepares multi-step analysis. It is replaceable, isolated and untrusted.
5. **Evidence and audit** — records source, actor, authority, approval, policy/version, state transition and outcome.

The Mudaala application remains the system of record. An agent receives narrow server-side capabilities and calls the owning domain service. It receives no direct database credentials, arbitrary SQL, shell, payment credentials, human admin session or unrestricted MCP tools.

Do not add a microservice for every department. Keep the business system modular within the current TypeScript/Next.js/Cloudflare and PostgreSQL/Prisma architecture. A separate long-running runtime may be justified for durable background coordination or model inference, but it must not run inside the commerce Worker or become required for Browse, sales recording or core merchant operations.

## 4. Identity and authority boundaries

The current model is still largely owner/User-based. Until a first-class Business/BusinessMembership model is implemented and proven, integrations must use current authenticated owner scope. They must not pretend that a user ID is already a fully scoped business identity or accept owner/business IDs supplied by an agent as authority.

For every task and tool call, the application must derive the actor from authenticated service identity and the current user's session/mandate. It must re-check allowed owner, business, relationship, object, state and fields at the time of the operation. Task ownership at creation is not perpetual permission.

Use these authority levels:

| Level | Meaning |
|---|---|
| Observe | Read only the records necessary for the task |
| Analyse | Calculate and explain from those records |
| Prepare | Create an inert draft or recommendation |
| Request | Ask an authorised person to approve a proposed change |
| Execute | Perform a narrowly scoped domain transition after fresh authorisation |

Financial transfers, credit decisions, supplier acceptance, stock deductions, fulfilment and high-impact trust decisions cannot be inferred from chat history or model output. Consent, terms and approvals must be explicit, current and recorded.

## 5. First candidate cross-system workflow: supplier restock

The old #384 branch contains a useful read-only pattern. Rebuild it against current Mudaala services rather than copying the branch unchanged.

**Input facts:** the retailer's authenticated identity, current tracked stock, reorder thresholds, active/conditional supplier partnerships, accepted terms and allowed supplier products.

**Work:** compare retailer stock with eligible products and accepted supplier conditions; identify missing, stale or inconsistent facts; prepare a short recommendation with the supporting records and unknowns.

**Output:** a private recommendation for the requesting retailer, with source evidence and links to the relevant Mudaala supplier relationship.

**Authority:** observe and analyse only. No purchase order, supplier message, reservation, notification, stock write, payment or credit action. The retailer decides what to do next.

This workflow tests whether inventory, procurement relationships and management decision support can work together without introducing a second product catalogue or stock ledger.

## 6. Rebuild sequence

1. Reconstruct one minimal, durable task-coordination foundation from current main. Port tenant-scoped lifecycle ownership, owner immutability, idempotency and audit before connecting an external runtime.
2. Prove restricted-role tenant isolation, replay prevention, concurrent update/cancellation handling, worker leases, retry classification, dead-letter behaviour and crash recovery.
3. Rebuild one deterministic merchant-performance or discovery connection against current Mudaala routes, with local/manual fallback and flags off by default.
4. Add the read-only supplier-restock workflow using current stock and accepted wholesale terms.
5. Commission an isolated staging runtime with synthetic data, staging credentials, monitoring, backups and a named operator.
6. Expand to other systems only after a real workflow, evidence, security boundary and measurable operating benefit are demonstrated.

The 40-module register is a capability inventory, not a roster of agents or a commitment to implement 40 models. A capability may be a deterministic rule, calculation, validation, moderation control, workflow or optional model-assisted step. It must have a real business purpose and a domain owner.

## 7. Acceptance and release gates

A feature is not operational because a file, tool, skill or screen exists. Each increment must prove:

- exact current-main base and complete changed-file inventory;
- TypeScript/Python tests, Worker build, relevant API/integration tests and real browser journey on the exact head;
- restricted-role tests proving tenant isolation and immutable ownership;
- safe handling of duplicate delivery, concurrent operations, provider timeout, worker restart and partial failure;
- proof that all writes pass through the owning domain service;
- durable task, result and audit evidence with traceable actor, scope and outcome;
- optional-runtime failure leaves the core/manual workflow usable;
- staging validation with synthetic or explicitly consented data only.

## 8. Current implementation boundary

The Mudaala release/recovery freeze remains in force. This direction does not authorise production migrations, secrets, feature flags, data changes, service provisioning or deployment. The next implementation slice, after the existing release gates permit it, is to prove the minimal tenant-safe task lifecycle—not to deploy an autonomous agent.

## Sources

- [Mudaala business operating system](../../commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md)
- [System inventory](./01-system-inventory.md) · [End-to-end workflows](./02-end-to-end-workflows.md) · [Depth findings](./03-depth-findings.md)
- [PR reconciliation evidence](./17-agent-and-systems-consolidation.md)
- [Hermes application integration audit](../../HERMES_MUDAALA_INTEGRATION.md)
