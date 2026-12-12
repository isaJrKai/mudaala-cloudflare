# Mudaala Coordination Task Foundation

**Status:** Internal foundation proposal on feat/tenant-safe-task-foundation-2026-12-11. Not merged, provisioned as a worker, enabled for production execution or deployed.

## Purpose

Provide durable, owner-scoped coordination for bounded work that a Mudaala business system may later request. A task is an execution envelope only. It is not a second sales, inventory, supplier, customer, finance or fulfilment record.

The first implementation does not connect an LLM, Nous Hermes, MCP, Telegram, WhatsApp, cron worker or external queue. It does not expose public task APIs. There is no dispatcher/outbox publisher yet; CoordinationTaskEvent is the append-only lifecycle evidence ledger for this foundation, not a claim of delivered messages.

## Current authority model

Mudaala does not yet have first-class Business/BusinessMembership authority. For this foundation, ownerId is the authenticated Mudaala User.id; submittedByUserId must equal that same user. The database enforces this equality and prevents either value from being changed after creation.

Every service call must receive ownerId from trusted server-side authentication or a separately verified owner-scoped worker context. It must never come from request JSON, task payload, model output or a channel-supplied owner identifier. The library deliberately does not create a route or worker that could establish this authority implicitly.

Every database operation runs inside one transaction after setting app.mudaala_owner_id with transaction-local set_config. RLS filters every task, attempt and event row to that owner. The setting cannot leak into the next transaction when Hyperdrive reuses a connection. Direct Supabase anon/authenticated roles are denied.

## Records

- **CoordinationTask** stores task type/version, bounded JSON payload and hash, owner-scoped idempotency key, lifecycle status/version, attempt budget, active lease hash/expiry and a bounded result/failure classification.
- **CoordinationTaskAttempt** stores one attempt's number, lease hash, start and one-time final outcome.
- **CoordinationTaskEvent** stores each lifecycle transition with owner, actor class (OWNER, WORKER, SYSTEM), prior/new state, version, timestamp and minimal details. Event updates are prohibited. Runtime has no event UPDATE/DELETE privilege.

Task ownership, submitter, request type/version, payload/hash, idempotency key, attempt budget and creation time are immutable. State changes must use the documented transition graph and increment the version exactly once. Same-state updates cannot change business/lifecycle fields. Attempt identity is immutable and an attempt can be finalised once.

Credential-like fields (password, secret, token, credential, authorization, cookie, API key or private key) are rejected recursively in task payload/result JSON. Payload and result are limited to 32 KB and JSON objects. Raw lease tokens are returned once to the claimant; only SHA-256 digests are stored. Raw provider errors are not persisted; failure codes are bounded and normalised.

## Lifecycle

| Current | Next | Meaning |
|---|---|---|
| QUEUED | RUNNING | One worker wins atomic compare-and-set claim; attempt count increments and a bounded lease is recorded |
| QUEUED | CANCELLED | Owner cancels work before it starts |
| RUNNING | SUCCEEDED | Current unexpired lease holder records the result |
| RUNNING | QUEUED | Retryable failure with remaining attempt budget |
| RUNNING | FAILED | Permanent/unknown failure or exhausted retry budget |
| RUNNING | CANCEL_REQUESTED | Owner asks the active worker to stop |
| CANCEL_REQUESTED | CANCELLED | Current lease holder acknowledges, or lease recovery finalises cancellation |

Success/failure/attempt outcomes and transition evidence are committed in the same database transaction. Completion, failure and cancellation are compare-and-set operations using owner, task ID, expected state/version and active lease hash/expiry. A stale or expired worker cannot commit. A concurrent cancellation/completion race is settled by the first committed state transition.

Expired RUNNING leases return to QUEUED while attempts remain, otherwise FAILED. An expired CANCEL_REQUESTED task becomes CANCELLED. Retry count is bounded (1–10, default 3). Unknown errors fail closed. No automatic retry is applied to a domain write: future domain operations must have their own idempotency and owning-domain transaction boundary.

## What is deliberately absent

- No global cross-tenant worker claim. Claims require an owner-scoped context.
- No worker deployment, queue consumer, cron trigger, model backend, MCP tool or agent prompt.
- No notification, supplier message, purchase order, stock update, payment or other commerce write.
- No public APIs or UI.
- No outbox delivery/reconciliation service. The transition ledger exists; event publication and consumer deduplication require a later separately reviewed slice.
- No Business/BusinessMembership shortcut. When that model exists, the authority mapping must be redesigned and tested rather than silently reinterpreting User IDs.

## Validation

CI applies the migration to disposable PostgreSQL and verifies FORCE RLS, owner-scope policies, direct API denial and least-privilege grants. Integration tests run through mudaala_runtime and cover owner isolation with known IDs, immutable task ownership, idempotent replay/payload conflict, credential rejection, concurrent claim, lease fencing, retry exhaustion, cancellation, lease expiry recovery, event versioning/actor class, append-only evidence and absence of runtime DELETE/UPDATE privileges where prohibited.

These tests are not evidence of production migration or tenant authority beyond the authenticated owner model. The production release/recovery freeze stays in force.
