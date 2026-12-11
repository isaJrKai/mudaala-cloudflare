# 18 — Systems-First Operating Architecture

**Review date:** 11 December 2026 (Africa/Kampala)  
**Repository:** isaJrKai/mudaala-cloudflare  
**Status:** Consolidated architecture and implementation contract. Documentation only; no schema or runtime has been created.

## 1. Governing principle

Mudaala is building systems.

The systems must support real commercial and operating work: sales, customer relationships, marketing, procurement, inventory, finance, fulfilment, management, trust and safety, and domain-specific operations. Their records and workflows are the product's substance.

An agent may help someone understand a situation, prepare work or carry out a narrowly authorised operation. A language model is optional infrastructure used only where it adds measurable value. AI readiness, number of agents and model sophistication are not product goals.

The sequence is: understand real work; build records, rules, workflows, controls, evidence and accountability; connect systems without duplicating facts; automate only where it reduces real work safely; preserve a manual path.

## 2. System ownership, not a collection of agents

Each business system owns its records, validations and state transitions. A supporting agent does not own a parallel copy.

| System | Example authoritative work |
|---|---|
| Sales | Enquiry progression, quote/acceptance where supported, recorded sale and commercial outcome |
| Customer relationships | Permitted customer identity, interactions, service history and consent |
| Marketing | Campaigns, channels, spend, reach and attributed outcomes |
| Inventory | Products, units, counts, stock movements and availability rules |
| Procurement | Supplier offers, requirements, quotations, purchase decisions and receipts |
| Finance | Invoices, receivables/payables, payment evidence, reconciliation and settlement |
| Fulfilment | Allocation, picking, dispatch, custody, delivery, returns and exceptions |
| Management | Plans, responsibilities, approvals, targets and operational review |
| Trust and safety | Evidence, verification, policy decisions, cases, appeals and audit |

These are responsibilities, not a mandated list of apps or microservices. Several may remain modular domains inside the existing Mudaala application.

**One business fact, one authoritative record, many useful experiences.** Do not recreate a sale for an agent, copy stock into an agent database or let a channel establish a second customer or merchant identity.

## 3. Shared operating architecture

1. **Experience adapters** — web, Telegram, WhatsApp and future channels collect requests and show progress. They are not business-system owners.
2. **Domain services** — existing Mudaala services own commercial validation and state changes. The same service is used regardless of the initiating channel.
3. **Execution coordination** — accepts bounded work, resolves trusted actor and scope, schedules/retries tasks, applies budgets, records receipts and supports cancellation/recovery.
4. **Optional reasoning backend** — interprets language or prepares analysis. It is replaceable, isolated and untrusted.
5. **Evidence and audit** — records source, actor, authority, approval, policy/version, state transition and outcome.

Mudaala remains the system of record. An agent receives narrow server-side capabilities and calls the owning domain service. It receives no direct database credentials, arbitrary SQL, shell, payment credentials, human admin session or unrestricted MCP tools.

Keep business systems modular within the current TypeScript/Next.js/Cloudflare and PostgreSQL/Prisma architecture. A separate long-running runtime may be justified for durable coordination or model inference, but it must not run inside the commerce Worker or become required for Browse, sales recording or core merchant operations.

## 4. Identity and authority boundaries

The current model is still largely owner/User-based. Until a first-class Business/BusinessMembership model is implemented and proven, integrations use the current authenticated owner scope. They must not pretend a user ID is already a fully scoped business identity or accept owner/business IDs supplied by an agent as authority.

For every task and tool call, derive the actor from authenticated service identity and the current user's session/mandate. Re-check allowed owner, business, relationship, object, state and fields at operation time. Task ownership at creation is not perpetual permission.

| Level | Meaning |
|---|---|
| Observe | Read only records necessary for the task |
| Analyse | Calculate and explain from those records |
| Prepare | Create an inert draft or recommendation |
| Request | Ask an authorised person to approve a proposed change |
| Execute | Perform a narrowly scoped domain transition after fresh authorisation |

Financial transfers, credit decisions, supplier acceptance, stock deductions, fulfilment and high-impact trust decisions cannot be inferred from chat history or model output. Consent, terms and approvals must be explicit, current and recorded.

## 5. First candidate cross-system workflow: supplier restock

The old #384 branch contains a useful read-only pattern. Rebuild it against current Mudaala services rather than copying the branch unchanged.

**Inputs:** retailer's authenticated identity, tracked stock, reorder thresholds, active/conditional supplier partnerships, accepted terms and eligible supplier products.

**Work:** compare stock with eligible products and accepted supplier conditions; flag missing, stale or inconsistent facts; prepare a recommendation with supporting records and unknowns.

**Output:** a private recommendation for the requesting retailer, with source evidence and links to the relevant supplier relationship.

**Authority:** observe and analyse only. No purchase order, supplier message, reservation, notification, stock write, payment or credit action. The retailer decides what to do next.

This tests whether inventory, procurement relationships and management decision support can connect without a second product catalogue or stock ledger.

## 6. Rebuild sequence and task-coordination contract

Reconstruct one minimal, durable task foundation from current main. Port #343's tenant-scoped lifecycle ownership before connecting an external runtime. The contract below is a design proposal, not a claim that these tables or endpoints already exist.

### 6.1 Minimal task record

The logical envelope needs: task identifier; current owner scope; submitting actor; task type and contract version; validated input/reference and payload hash; idempotency key; lifecycle state and version; attempt count and limit; lease token and expiry; cancellation request time; result reference; classified failure; trace/correlation reference; created/updated/completed timestamps.

Use the current authenticated owner/User scope. Do not invent tenant authority until Business/BusinessMembership exists. The submitting actor is immutable after creation. Owner scope and submitter are set by the trusted application, never copied from model output or an untrusted request body.

Store execution attempts and results as separately attributable evidence linked to the task and the same owner scope. Result writes must not be able to change task ownership or overwrite another task's result by guessing an identifier.

### 6.2 Lifecycle

| State | Allowed next state | Rule |
|---|---|---|
| queued | running, cancelled | A worker claims with an atomic compare-and-set; a pre-start cancellation can terminate it |
| running | succeeded, queued, failed, cancel_requested | Only the holder of the current lease may report an outcome |
| cancel_requested | cancelled, succeeded, failed | Resolve the race transactionally; do not leave an ambiguous terminal state |
| succeeded | — | Terminal and immutable |
| failed | — | Terminal after a permanent error or exhausted retry policy |
| cancelled | — | Terminal; no later worker may revive it |

A retryable failure returns to queued only through a recorded transition and only while attempts remain. Exhaustion moves the task to failed/dead-letter handling; it never silently disappears. Terminal states cannot be reopened by a stale worker.

### 6.3 Mandatory invariants

- **Tenant/owner isolation:** every read, claim, update, cancellation, result and audit lookup is scoped by the authenticated owner. A task ID alone is never authority.
- **Immutable submitter:** submitting actor is set once. Lifecycle updates cannot replace it.
- **Compare-and-set updates:** predicates include task ID, owner scope, expected state/version and, for worker outcomes, the active lease token. Stale writes affect zero rows and are treated as conflicts.
- **Idempotent creation:** a unique owner-scoped idempotency key plus payload hash returns the existing task for an identical replay. Reusing the key with different input is a conflict, not a second task.
- **Lease fencing:** claim/renew/ack requires the current unguessable lease token and valid expiry. A worker whose lease expired cannot finish or write results after another worker takes over.
- **Fresh authority:** before any domain write, resolve the actor and re-check permission, relationship, target object, current state and approved fields. Creation-time permission is insufficient.
- **Append-only evidence:** record who/what caused each transition, prior and new state, timestamps, reason/classification and correlation ID. Runtime roles cannot rewrite or delete the audit trail.
- **Domain ownership:** every commercial write goes through the owning Mudaala domain service. The coordination layer does not create a second sales, stock, supplier, customer or finance ledger.

### 6.4 Failure, retry and cancellation

Classify errors as transient, permanent, policy/authority denied, conflict, cancelled or unknown. Retry only transient failures, with a bounded attempt count and bounded backoff with jitter. Never retry a non-idempotent domain write blindly. Unknown errors fail closed and remain inspectable.

Commit task transition and its outbox/audit event atomically. Outbox delivery is at-least-once; every consumer must deduplicate by stable event identity. A worker claim is leased, recoverable after expiry and fenced by the lease token. Cancellation and completion race through one transactional compare-and-set/locking boundary; whichever commits first determines the recorded outcome.

Keep execution results immutable or versioned with explicit supersession. A late result from a stale lease is rejected. Do not send notifications or supplier messages from this first foundation.

## 7. Acceptance evidence before any runtime is connected

The first implementation slice must prove, against disposable data and a restricted database role:

- Owner A cannot read, claim, update, cancel or fetch the result of Owner B's task, even with a known task/result ID.
- A task's submitter and owner scope cannot be changed by any lifecycle update.
- Duplicate creation returns one task; same key with a different payload is rejected.
- Two workers cannot own the same live lease; expired workers cannot renew, complete or save results.
- Concurrent cancellation/completion has one deterministic, auditable terminal outcome.
- Worker crash, lease expiry, retry limit, permanent error and dead-letter path are recoverable and observable.
- Outbox redelivery does not repeat a business effect; audit records survive retries and task failure.
- All protected reads/writes use current server-derived scope and restricted-role/RLS controls.
- No external model/runtime is needed for core merchant operations; flags remain off and manual operation remains available.

The test matrix must include cross-owner access attempts, forged owner/submitter values, replay, payload mismatch, stale lease, race conditions, result substitution, outbox duplication, crash recovery and denied domain writes. Use synthetic data only.

After this foundation is proven, rebuild one deterministic analytics/discovery connection against current routes, then the read-only supplier-restock workflow. Stage an external runtime only with isolated infrastructure, synthetic/consented data, separate credentials, monitoring, backup/recovery and a named operator.

## 8. Release boundary and Phase Two exit

The Mudaala release/recovery freeze remains in force. This architecture does not authorise production migrations, secrets, feature flags, production data changes, service provisioning or deployment. No old PR stack is accepted wholesale.

Phase Two is complete when the PR reconciliation is evidence-linked, one systems-first architecture is documented, the unsafe lifecycle-store divergence is explicitly rejected, the next foundation has implementable invariants and tests, and the old PRs remain untouched pending review. The next phase is a separately reviewed, current-main implementation of the tenant-safe task lifecycle — not deployment of an autonomous agent.

## Sources

- [Mudaala business operating system](../../commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md)
- [System inventory](./01-system-inventory.md) · [End-to-end workflows](./02-end-to-end-workflows.md) · [Depth findings](./03-depth-findings.md)
- [PR reconciliation evidence](./17-agent-and-systems-consolidation.md)
- [Hermes application integration audit](../../HERMES_MUDAALA_INTEGRATION.md)
