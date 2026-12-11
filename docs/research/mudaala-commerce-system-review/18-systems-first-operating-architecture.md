# 18 — Systems-First Operating Architecture

**Review date:** 11 December 2026 (Africa/Kampala)  
**Repository:** isaJrKai/mudaala-cloudflare  
**Status:** Architecture and implementation contract. Documentation only; no schema/runtime created.

## 1. Governing principle

Mudaala is building connected systems for real commercial work: records, rules, workflows, controls, evidence and accountability. An agent may help someone understand, prepare or perform a narrowly authorised operation. A model is optional infrastructure, not the product or source of truth. Agent count and model sophistication are not product goals.

Understand the domain; build its operating system; connect it without duplicating facts; automate only where it safely reduces real work; preserve a manual path.

## 2. Domain ownership

Business systems own their records, validations and transitions: sales, customer relationships, marketing, inventory, procurement, finance, fulfilment, management, trust and safety, plus domain-specific operations. These are responsibilities, not mandated apps or microservices.

**One business fact, one authoritative record, many useful experiences.** Do not recreate sales for agents, copy stock into agent databases or let channels establish duplicate identities.

## 3. Shared architecture

1. **Experience adapters** collect requests and show progress; they do not own business state.
2. **Domain services** own commercial validation/transitions, regardless of initiating channel.
3. **Execution coordination** scopes bounded work, schedules/retries, applies budgets, records receipts and supports cancellation/recovery.
4. **Optional reasoning backend** interprets language or prepares analysis; replaceable, isolated and untrusted.
5. **Evidence/audit** records source, actor, authority, approval, policy/version, transition and outcome.

Mudaala remains the system of record. Agents get narrow server-side capabilities and call owning domain services. No direct DB credentials, arbitrary SQL, shell, payment credentials, human admin sessions or unrestricted MCP tools. A separate runtime may support coordination/inference, but cannot run inside the commerce Worker or be required for Browse, sale recording or core merchant operations.

## 4. Identity and authority

The current model is largely owner/User-based. Until Business/BusinessMembership exists and is proven, use current authenticated owner scope. Do not treat a user ID as a business identity or accept agent-supplied owner/business IDs as authority.

Derive actor/scope from authenticated service identity and the current user's session/mandate. Re-check owner, relationship, object, state and allowed fields at operation time; creation-time permission is not perpetual authority.

| Level | Authority |
|---|---|
| Observe | Read required records |
| Analyse | Calculate/explain from those records |
| Prepare | Create an inert draft/recommendation |
| Request | Ask an authorised person to approve |
| Execute | Perform a narrow domain transition after fresh authorisation |

Financial transfers, credit decisions, supplier acceptance, stock deductions, fulfilment and high-impact trust decisions require explicit, current, recorded approval. Chat history or model output cannot grant authority.

## 5. First cross-system workflow: supplier restock

Rebuild the read-only pattern in old PR #384 against current Mudaala services, not by copying that branch.

**Inputs:** authenticated retailer, tracked stock, reorder thresholds, active/conditional supplier partnerships, accepted terms and eligible supplier products.

**Work/output:** compare stock with eligible products and accepted supplier conditions; flag missing/stale facts; prepare a private recommendation with evidence, unknowns and supplier-relationship links.

**Authority:** observe and analyse only. No purchase order, supplier message, reservation, notification, stock write, payment or credit action. The retailer decides.

## 6. Rebuild sequence and task-coordination contract

Reconstruct one minimal, durable task foundation from current main. Port #343's tenant-scoped lifecycle ownership before connecting an external runtime. This is a proposal, not a claim that these tables/endpoints exist.

### 6.1 Logical task envelope

Minimum fields: task ID; owner scope; submitting actor; task type/contract version; validated input/reference and payload hash; idempotency key; state/version; attempt count/limit; lease token/expiry; cancellation time; result reference; classified failure; trace reference; timestamps.

Use current authenticated owner/User scope; do not invent tenant authority before Business/BusinessMembership exists. The trusted app sets owner and submitter; submitter is immutable. Model output/request bodies cannot set authority. Attempts/results are separate evidence linked to the task and same owner scope.

### 6.2 Lifecycle

| State | Allowed next state | Guard |
|---|---|---|
| queued | running, cancelled | Atomic worker claim; pre-start cancellation |
| running | succeeded, queued, failed, cancel_requested | Worker outcomes require the current live lease token; the owner may request cancellation with an owner-scoped state/version compare-and-set; a recovery actor may requeue or fail only after atomically verifying lease expiry and fencing the old token. |
| cancel_requested | cancelled | The owner request wins the state transition; the current worker may acknowledge cancellation with its live token, or recovery marks it cancelled after lease expiry. |
| succeeded / failed / cancelled | — | Terminal; no stale worker can revive |

A retryable failure returns to queued only through a recorded transition and while attempts remain. Exhaustion becomes failed/dead-letter work, never silent disappearance.

### 6.3 Non-negotiable invariants

- **Owner isolation:** every read, claim, update, cancel, result and audit lookup includes authenticated owner scope. Task ID alone is never authority.
- **Immutable submitter:** set at creation; lifecycle saves cannot replace it.
- **Compare-and-set:** updates predicate on task ID, owner, expected state/version and current lease token for worker outcomes. Stale writes affect zero rows.
- **Idempotency:** unique owner-scoped key plus payload hash. Identical replay returns the same task; key reuse with different input conflicts.
- **Lease fencing:** a successful claim from `queued` atomically creates the first unguessable token and expiry. Renewals and worker acknowledgements require the current token and a live expiry. After expiry, a recovery actor uses a state/version/expired-lease compare-and-set, clears or rotates the token, and requeues or fails the task; this fences the old worker.
- **Fresh authority:** before domain writes, re-check actor, permission, relationship, target, state and approved fields.
- **Append-only evidence:** record actor/source, prior/new state, time, reason/classification and correlation ID. Runtime roles cannot rewrite/delete audit history.
- **Domain ownership:** commercial writes pass through owning Mudaala services; no parallel sales, stock, supplier, customer or finance ledger.

### 6.4 Failure, retry and cancellation

Classify errors as transient, permanent, denied, conflict, cancelled or unknown. Retry only transient errors, with bounded attempts/backoff and jitter. Never blindly retry non-idempotent writes; unknown failures fail closed.

Commit state transition and audit/outbox event atomically. Delivery is at-least-once; consumers deduplicate by stable event ID. Claims atomically create a lease. An owner may request cancellation while a worker holds a live lease; the request uses an owner-scoped state/version compare-and-set and does not authorise the worker to write a result. Cancellation/completion use one transactional compare-and-set boundary: whichever valid transition commits first determines the outcome. A task in `cancel_requested` can only become `cancelled`. Expired leases are recovered by an actor that verifies expiry and fences the previous token before retry or terminal failure. Results are immutable or versioned; stale-lease results are rejected. No notifications or supplier messages in the first foundation.

## 7. Acceptance evidence before runtime connection

Use disposable data and a restricted role. Prove:

- Owner A cannot read, claim, update, cancel or fetch Owner B's task/result, even with known IDs.
- Owner/submitter are immutable; forged scope is ignored/rejected.
- Duplicate creation returns one task; payload mismatch on key reuse conflicts.
- Two workers cannot hold one live lease; expired workers cannot renew, complete or save results.
- Concurrent cancel/complete has one deterministic, auditable terminal outcome.
- Crash, lease expiry, bounded retry, permanent error and dead-letter paths recover and remain observable.
- Outbox replay does not repeat business effects; audit survives retries/failure.
- Restricted-role/RLS controls protect operations; domain writes cannot bypass domain services.
- Core merchant operations work without runtime; flags stay off and manual operation remains available.

Test cross-owner access, forged scope/submitter, replay, payload mismatch, stale lease, cancel races, result substitution, outbox duplication, crash recovery and denied writes with synthetic data only.

After this foundation passes, rebuild one deterministic analytics/discovery connection against current routes, then the read-only restock workflow. Stage a runtime only with isolated infrastructure, synthetic/consented data, separate credentials, monitoring, backup/recovery and a named operator.

## 8. Release boundary and Phase Two exit

The release/recovery freeze remains. This architecture does not authorise production migrations, secrets, flags, production data changes, service provisioning or deployment. No old PR stack is accepted wholesale.

Phase Two is complete when reconciliation is evidence-linked, the systems-first architecture is documented, the unsafe lifecycle-store divergence is rejected, the next foundation has implementable invariants/tests, and old PRs remain untouched pending review. Next is a separately reviewed current-main implementation of the tenant-safe task lifecycle — not an autonomous-agent deployment.

## Sources

- [Mudaala business operating system](../../commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md)
- [System inventory](./01-system-inventory.md) · [End-to-end workflows](./02-end-to-end-workflows.md) · [Depth findings](./03-depth-findings.md)
- [PR reconciliation evidence](./17-agent-and-systems-consolidation.md)
- [Hermes application integration audit](../../HERMES_MUDAALA_INTEGRATION.md)
