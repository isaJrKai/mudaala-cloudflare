# Delivery reliability, notification dispatcher and order-event foundation

**Status:** implementation plan; no application code or database migration is included in this commit.  
**Baseline:** `main` at `3f527e349a75a24a6bd3ce772d55ab798f748186` (2026-12-26 audit).  
**Scope:** retry scheduling, durable notification dispatch, and the event/promise foundation needed for order fulfilment.  
**Out of scope:** deploying an order checkout, courier integrations, payment processing, customer marketing campaigns, or changing production data.

## 1. Executive decision

Build this in three independently reviewable engineering slices:

1. **Make existing Telegram enquiry retries run on their intended 15-minute cadence.** Keep the daily maintenance sweep daily. Do not call the whole sweep every 15 minutes.
2. **Make push delivery an explicit, durable dispatch workflow.** Persist the notification and its push intent together, deliver after commit, and let a bounded scheduled dispatcher recover work after a Worker crash. Preserve the in-app notification centre and existing per-notification push lease.
3. **Add an append-only order event foundation only after reconciling the separate commerce-orders branch with current main.** The order aggregate, its accepted promises and its event history must be the source of truth. Buyer/seller notifications are projections of those events, not the event record itself.

Do not merge `feat/commerce-orders-inventory` wholesale. At this audit it is **139 commits ahead and 347 behind main**, with a merge base at `bb0d71d9b9965016925b504b9f78f5bb145cba8b`. It is a valuable source for the order aggregate, stock reservations and delivery options, but it must be reconciled file-by-file against the current schema, runtime security model and notification work.

## 2. Verified current-main baseline

The audit read current `main` at the SHA above. These findings are limited to the inspected paths; they are not a claim that every app file or live production behaviour was exhaustively tested.

### 2.1 Telegram enquiry delivery

- `src/lib/enquiry-delivery-policy.ts` already defines a five-attempt ceiling, delays of 15, 30 and 60 minutes (capped at 60), a ten-message page and concurrency of five.
- `src/lib/enquiry-delivery.ts` already persists delivery state on `EnquiryMessage`, claims rows with a 30-second lease, increments attempts before the external call, applies an eight-second Telegram timeout and uses conditional updates to finish or release a claim.
- `src/app/api/cron/sweep/route.ts` invokes `retryPendingEnquiryMessages(10)`, but that route also expires listings, sends expiry notices, records price snapshots and prunes retention data.
- `custom-worker.ts` calls Growth Coach and supplier-restock reviews on the configured 15-minute cron. It calls `/api/cron/sweep` only when the scheduled time is 03:00 UTC.
- Therefore the retry policy is implemented, but the scheduler only makes it run in the daily sweep. Do not fix this by moving all maintenance work onto the quarter-hour path.

### 2.2 Web-push delivery and notification lifecycle

- `Notification` already persists in-app content, recipient, category, priority, source, dedupe key, action destination, lifecycle timestamps and aggregate push-delivery state.
- `src/lib/push-delivery.ts` claims a notification with a 30-second lease, sends to the user's current subscriptions, removes expired 404/410 endpoints and records aggregate accepted/rejected results. Its retry ceiling is four attempts, with a 15-minute delay.
- `src/lib/notification-policy.ts` currently limits `pushRetryWhere` to `GROWTH` and `SOCIAL`, and only rows with a prior push attempt are eligible. This correctly avoids turning every in-app-only notification into a push, but it excludes future `SYSTEM` order notifications.
- `src/app/api/cron/growth-coach/route.ts` runs the push retry scan on the quarter-hour Worker path. It also reactivates due snoozes and runs Growth Coach merchant work.
- Current direct push call sites found by code search are `src/app/api/profile/route.ts`, `src/app/api/enquiries/route.ts`, and `src/app/api/enquiries/[id]/messages/route.ts`; Growth Coach also dispatches snooze reactivations and retry candidates.
- Notification creation is often transactional, while push is sent after the transaction. This is the correct ordering, but a process crash between commit and dispatch can leave a notification without a recorded push attempt. There is no durable explicit field saying that this notification was intended for push.
- The service worker uses notification tags for replacement behaviour, but the current push payload does not expose an order-level stable tag. That is a later presentation enhancement; first make delivery durable.

### 2.3 Existing order foundations are not on main

Current-main `prisma/schema.prisma` contains `Sale`, `SaleConfirmation`, `StockMovement`, `Listing`, `ListingVariant`, `Enquiry` and `EnquiryMessage`. It does **not** contain `CommerceOrder`, `CommerceOrderItem`, `StockReservation` or `DeliveryOption`.

The separate `feat/commerce-orders-inventory` branch introduces those order and stock reservation models, order APIs, buyer/seller screens and a migration with server-only RLS. Its documented state says the production database has not been migrated and no deployment has been performed. Its delivery estimate is not yet a seller-accepted, timestamped delivery promise, and its order transitions do not yet provide a complete append-only delivery event history.

### 2.4 Existing test commands

The current package scripts include:

- `bun run test:commercial-reliability` — includes `src/lib/enquiry-delivery.test.mjs`.
- `bun run test:notifications` — notification policy and safe-link tests.
- `bun run test:web-push` — Web Push payload/transport tests.
- `bun run test:notification-buttons-browser` — browser notification action regression.
- `bun run test:tenant-isolation` — tenant query isolation.
- `bun run lint`, `bun run build`, and Prisma generate/migration validation as available in the repository CI workflow.

The test files are Bun tests; do not introduce a second test runner for these focused policies without a clear reason.

## 3. Target architecture and invariants

### 3.1 Two transport queues, one notification intent model

Keep the transports distinct because they have different delivery semantics:

- **Telegram enquiry messages:** the existing `EnquiryMessage` row is already the durable outbox. Retry the persisted message itself; do not create a duplicate notification for each retry.
- **Browser push:** a persisted `Notification` is the user-visible in-app record. A durable push intent marks that the same record should also be attempted on subscribed devices. Retry delivery of that record, not creation of another notification.

Do not describe provider acceptance as proof of device display or human reading. Track the strongest evidence actually available: queued, attempt started, provider accepted/rejected, endpoint removed, in-app read, action opened and later commercial outcome.

### 3.2 Core invariants

1. A message or notification is persisted before any external provider is called.
2. A retry never creates a second logical message, order event or notification.
3. Every scheduled batch has a hard page limit, concurrency limit, timeout and bounded attempt count.
4. A lease/conditional claim prevents concurrent Workers from sending the same record at the same time.
5. A stale lease can be recovered after a Worker crash.
6. In-app-only notifications remain in-app-only; push is explicit, never inferred from category alone.
7. A buyer or seller receives only their own authorised order view and notification.
8. The order event is written in the same database transaction as the order state transition.
9. A promise is not presented as guaranteed until the responsible party has accepted it.
10. A changed promise is recorded as a new event; previous commitments are not overwritten or erased.
11. No delivery completion is inferred solely from a notification send, a courier status claim or a location ping.
12. Scheduled work is idempotent and safe to invoke more than once.

## 4. Slice A — fix Telegram retry scheduling

### 4.1 Change

Create a dedicated authenticated endpoint, proposed path:

`POST /api/cron/delivery-dispatch`

It should perform only bounded delivery work:

- Call `retryPendingEnquiryMessages(ENQUIRY_DELIVERY_BATCH_SIZE)`.
- Return counts for checked, sent, still pending and permanently failed.
- Keep the existing cron-secret validation and fail-closed behaviour.
- Keep the current lease, retry policy, request timeout, concurrency and maximum attempt count.
- Do not run listing expiry, price snapshots, retention pruning or Telegram intake cleanup from this endpoint.

Add the endpoint to `runScheduledJobs` in `custom-worker.ts`, so it is called on each configured 15-minute invocation. Keep `/api/cron/sweep` under the 03:00 UTC condition.

Avoid coupling retry success to Growth Coach success. The scheduled orchestration should attempt the independent delivery endpoint even if another independent scheduled task fails. Prefer isolated error handling and structured outcome logs per scheduled endpoint, while ensuring the overall `waitUntil` promise still surfaces a failed job to Worker logs/observability.

### 4.2 Retry semantics to preserve

With the current policy, attempt one failing at time T schedules the next attempt for T+15m; attempt two schedules T+30m; attempt three and four schedule T+60m; attempt five exhausts the retry budget. The 15-minute scheduler is a polling cadence, not an exact timer: a due item is processed on the first successful tick at or after `nextDeliveryAt`.

Keep the batch bounded at ten initially. Add metrics before raising it. A large backlog should drain over multiple invocations rather than creating a Telegram burst or an oversized Worker invocation.

### 4.3 Slice A tests

- Retry policy unit tests continue to prove 15/30/60-minute delays and attempt exhaustion.
- Scheduler tests prove `/api/cron/delivery-dispatch` is called on every 15-minute event.
- Scheduler tests prove `/api/cron/sweep` remains restricted to 03:00 UTC.
- The delivery endpoint rejects missing and invalid cron secrets.
- The delivery endpoint calls only the bounded retry function and does not call maintenance functions.
- Two overlapping invocations cannot claim/send the same message concurrently.
- A stale lease is recoverable; a live lease is not.
- Provider timeout, non-2xx, malformed Telegram response and missing recipient follow the existing bounded retry/exhaustion policy.
- Successful delivery clears `nextDeliveryAt` and lease, records `deliveredAt`, and does not retry.
- A repeated scheduler invocation after success does not send again.
- A ten-row backlog processes no more than ten rows in one endpoint invocation, at the existing concurrency ceiling.

## 5. Slice B — durable notification dispatcher

### 5.1 Add an explicit push-intent marker

Add nullable `Notification.pushRequestedAt DateTime?` and an index suitable for scanning due push work. This is an additive migration.

Why this is needed: `pushDeliveryStatus = NOT_ATTEMPTED` currently means either "push has not yet been attempted" or "this is an in-app-only notification". A dispatcher must not guess which interpretation applies.

Migration backfill:

- For existing notifications with `pushDeliveryAttempts > 0`, set `pushRequestedAt = COALESCE(pushLastAttemptAt, createdAt)`. These rows have demonstrably entered the existing push path and must remain retryable.
- Leave rows with zero attempts and no explicit push intent as NULL. This preserves in-app-only behaviour.
- Do not infer push intent from `category`, `priority` or `actionUrl`.

### 5.2 Central dispatcher API

Introduce a small server-only module (proposed `src/lib/notification-dispatcher.ts`) with a narrow typed contract:

- Persist notification content and recipient inside the caller's existing transaction.
- If the caller explicitly requests PUSH, set `pushRequestedAt` in that same transaction.
- After commit, attempt immediate push delivery for a bounded, known notification ID.
- If immediate delivery fails or the process stops after commit, the scheduled dispatcher discovers the persisted intent and retries it.
- In-app-only notifications are created without a push intent.
- The dispatcher never accepts arbitrary client-provided URLs or raw provider payloads. It uses the existing safe action URL policy and server-authored notification content.

Do not hide a transaction boundary inside a helper that unexpectedly commits the caller's transaction. Accept the Prisma transaction client (or expose a transaction-scoped create helper) so notification and push intent are atomic with the business event.

Migrate the existing direct call sites deliberately: welcome notification in `src/app/api/profile/route.ts`, new enquiry in `src/app/api/enquiries/route.ts`, enquiry reply in `src/app/api/enquiries/[id]/messages/route.ts`, plus Growth Coach snooze reactivation. Keep their user-visible content and dedupe keys unchanged in this slice. New order notifications must use the same explicit intent contract.

### 5.3 Dispatcher scan and retry

Add a dedicated scheduled scan (it can share the delivery-dispatch endpoint with Telegram because the endpoint is explicitly for bounded transport work) that:

- Selects only rows with `pushRequestedAt IS NOT NULL`.
- Selects active, unarchived, undismissed, incomplete and non-snoozed notifications.
- Selects rows with no attempt yet, or failed/partial/abandoned attempts whose retry delay has elapsed and attempts remain below four.
- Uses deterministic ordering by due/last-attempt timestamp then ID.
- Uses a strict batch cap and a concurrency cap; begin conservatively and measure Worker CPU/provider latency before increasing.
- Reuses `deliverPushNotification`'s conditional lease claim; the scan is advisory, the atomic claim is authoritative.
- Keeps the current 15-minute retry interval initially. Do not create a second independent retry schedule for the same notification.
- Does not repeatedly retry `NO_SUBSCRIPTIONS` rows. They remain visible in-app; a later explicit subscription reactivation policy can be designed separately.
- Respects user quiet hours only for non-transactional notifications. Critical order updates and time-sensitive buyer/seller actions need a separate policy and must not be silently suppressed by Growth Coach quiet-hour rules.

Change `pushRetryWhere` so eligibility is based on explicit push intent and retry state, not a hard-coded `GROWTH/SOCIAL` category list. Keep the rule that zero-attempt, no-intent in-app notifications are never scanned. Preserve the 48-hour retry horizon for existing non-transactional notifications unless product policy explicitly changes it; transactional order notifications should have an independently chosen retention/retry horizon, not inherit a marketing policy by accident.

### 5.4 Payload and device behaviour

In this slice, preserve current push payload shape and current notification-centre behaviour. Do not bundle a service-worker redesign into dispatcher reliability.

A later order-notification presentation change may add a stable order-scoped push `tag` so updates replace the previous lock-screen card. It must not replace the in-app order event history, and it must not rely on notification action buttons being supported on every browser. The order screen remains the authoritative place for actions.

### 5.5 Slice B tests

- Explicit PUSH intent sets `pushRequestedAt`; in-app-only creation leaves it NULL.
- Notification and push intent either both commit or both roll back.
- Crash after transaction commit but before immediate push is recovered by the scheduled scan.
- Existing rows with prior attempts are backfilled and remain eligible.
- Existing in-app-only rows with zero attempts are not pushed after migration.
- A SYSTEM/order notification with explicit intent is eligible.
- A SYSTEM notification without intent is not eligible.
- Read, snoozed, archived, dismissed and completed notifications are not pushed.
- Four attempts exhaust the push retry budget; the 15-minute retry delay is respected.
- A provider-accepted endpoint is counted as accepted, not as proof of display/read.
- 404/410 endpoints are removed; transient rejection remains retryable.
- Concurrent scans and immediate dispatch cannot duplicate an in-flight send.
- No-subscription notifications remain in-app and are not retried indefinitely.
- Safe URL validation and existing notification action/browser tests remain green.
- Existing Growth Coach and enquiry push behaviour is unchanged for the same inputs.

## 6. Slice C — order-event and promise foundation

### 6.1 Reconcile the order aggregate first

Before writing an order-event migration:

1. Rebase or selectively port the order work onto current main in a dedicated integration branch.
2. Reconcile `prisma/schema.prisma`, the commerce migration, stock ledger changes, RLS grants/policies, route handlers, API tests and UI dependencies.
3. Re-run schema/migration checks against a disposable PostgreSQL database and validate the current production schema snapshot without applying changes.
4. Resolve any schema drift or conflicting migration names before introducing new migration files.
5. Preserve current main's enquiry delivery, notification retry, audit, session, and tenant-isolation changes.
6. Do not deploy the order branch or apply its migration to production as part of this plan.

The order branch is not a safe merge unit because of its 139-ahead/347-behind divergence. Port the domain in reviewed, testable pieces.

### 6.2 Add an append-only order event model

After the `CommerceOrder` aggregate is reconciled, add a model conceptually equivalent to:

| Field | Purpose |
|---|---|
| `id` | Stable event ID |
| `orderId` | Required relation to one order |
| `eventType` | Server-validated event name |
| `actorType` | BUYER, SELLER, RIDER, SYSTEM or ADMIN |
| `actorUserId` | Nullable authenticated actor, when applicable |
| `idempotencyKey` | Unique key for a logical transition/event |
| `previousStatus` / `nextStatus` | Auditable order transition |
| `payload` | Small, typed, non-secret event details |
| `occurredAt` | Time the actor says the event happened |
| `recordedAt` | Server/database time the event was persisted |

Use a dedicated `CommerceOrderEvent` table rather than overloading `Notification` or `SaleConfirmation`. Events are operational facts; notifications are recipient-specific communication projections.

Initial event vocabulary should cover the transitions already represented by the order workflow: order placed, seller accepted/rejected, buyer cancelled, reservation expired, payment recorded/failed/refunded, preparation started, ready, courier assigned, picked up, out for delivery, delivery delayed, delivered, handover confirmed, completed and returned. Only enable event types when the corresponding authoritative transition exists.

Do not add a rider identity or courier API integration just to populate an event table. `actorType = SYSTEM` is valid for scheduled expiry; rider events remain unavailable until a rider workflow exists.

### 6.3 Add accepted promise fields, not speculative ETAs

The current commerce branch has a `deliveryEstimate` JSON snapshot and delivery-option min/max days. Keep those as an estimate/selection snapshot.

Add nullable, explicit promise fields only after seller confirmation is implemented:

- `promisedReadyAt` for pickup/preparation workflows.
- `promisedDeliveryAt` for delivery workflows.
- `promiseUpdatedAt` and `promiseUpdatedBy` for the current accepted promise.
- Actual milestone timestamps such as `readyAt`, `pickedUpAt`, `deliveredAt` only when the associated transition is accepted and recorded.

Every promise creation or revision must also append an order event with the prior and new promise values and actor. Do not backfill historical estimates into promised fields: the old estimate was not necessarily accepted by the seller. Existing rows remain NULL until an explicit promise is made.

A promise revision must require an authorised actor and a reason; notify the other participant with the revised time and an appropriate choice (accept revised time, cancel before fulfilment where policy permits, or contact support). Do not silently move the deadline.

### 6.4 Atomic transition and event transaction

All state-changing order endpoints should follow one transaction pattern:

1. Lock or conditionally update the order row to serialize competing transitions.
2. Verify actor role, tenant ownership, current status and transition legality.
3. Apply the order status/promise change.
4. Insert the idempotent `CommerceOrderEvent` row.
5. Insert recipient-specific `Notification` rows and explicit push intents for the required participants.
6. Commit.
7. Attempt immediate push dispatch after commit; scheduled dispatch recovers missed attempts.

A repeated request with the same idempotency key returns the original outcome and does not create another event or notification. A different request attempting an invalid transition returns a conflict and writes no event. Never call Telegram, Web Push, SMS or a courier API inside the database transaction.

### 6.5 Event and notification permissions

- Buyer can read only events for their own orders.
- Seller can read only events for orders where they are the seller.
- Rider can read only events for an order explicitly assigned to that rider, once assignments exist.
- Admin access must be audited and role-checked.
- Clients cannot insert, update or delete order events directly.
- Runtime database access follows the existing `mudaala_runtime` RLS pattern. The event table should be append-only for the application: grant the minimum SELECT/INSERT privileges needed; no ordinary UPDATE/DELETE path.
- Avoid storing full delivery addresses, phone numbers, access codes, payment secrets or raw chat contents in event payloads. Store references or narrowly scoped, redacted facts.

## 7. Migration plan and safety gates

### Migration A — notification push intent

Proposed schema change:

- Add nullable `Notification.pushRequestedAt TIMESTAMP(3)`.
- Add an index supporting push-intent scans, e.g. `(pushRequestedAt, pushDeliveryStatus, pushLastAttemptAt, createdAt)`.
- Backfill only records with `pushDeliveryAttempts > 0` using `COALESCE(pushLastAttemptAt, createdAt)`.
- Keep all other existing notifications untouched.

This is additive and should not change existing in-app reads. Validate the migration on a disposable database seeded with: in-app-only notification, successful push, failed push, partial push, exhausted push and a notification with an expired lease.

### Migration B — order event foundation

Only after the order aggregate has been reconciled and its migration is approved:

- Create `CommerceOrderEvent` with a foreign key to `CommerceOrder`, unique idempotency key and indexes on `(orderId, recordedAt, id)` and event type/time as needed.
- Enable RLS and explicitly deny direct `anon` and `authenticated` access, matching the repository's server-only commerce pattern.
- Grant the runtime role only the required SELECT/INSERT permissions and add an allow policy for that role.
- Add nullable promise/milestone columns to `CommerceOrder` only when the corresponding transition code is included.
- Do not fabricate historical order events or accepted promise timestamps for old records.
- Add no destructive column drops, status rewrites or stock-ledger backfills in this migration.

### Migration execution gates

1. Generate Prisma client from the proposed schema.
2. Validate migration SQL and migration ordering on a fresh disposable PostgreSQL database.
3. Validate an upgrade from a schema snapshot representative of current main.
4. Verify row-level security and grants using the same runtime role and direct API roles.
5. Run idempotent migration/redeploy checks and confirm migration checksums.
6. Capture schema diff and query plans for the new due-work indexes.
7. Obtain explicit production backup/restore approval before any production migration.
8. Apply only after code review, CI and a staged smoke test. Never use `prisma db push` as a substitute for the reviewed production migration.

## 8. Regression test matrix

| Area | Required regression |
|---|---|
| Telegram retry policy | 15/30/60-minute backoff, max attempts, no retry after SENT/FAILED exhaustion |
| Telegram scheduler | 15-minute endpoint runs each tick; daily sweep still only runs at 03:00 UTC |
| Telegram concurrency | Lease prevents duplicate sends; stale lease recovers; bounded batch and concurrency hold |
| Cron security | Missing/invalid secret rejected; no public unauthenticated dispatch |
| Push intent | Explicit push only; in-app-only records remain excluded |
| Push recovery | Commit-then-crash is recovered; prior-attempt rows backfilled; no duplicate notification |
| Push transport | Provider success/failure, 404/410 cleanup, timeout, no subscriptions and exhausted attempts |
| Notification lifecycle | Read/snooze/archive/dismiss/complete suppress delivery as intended |
| Notification privacy | Recipient scoping, safe action URLs, no private buyer data in seller notification |
| Order transition | Every legal transition creates one event; invalid transition creates none |
| Order idempotency | Replayed request creates no duplicate event, notification or stock movement |
| Promise integrity | Initial promise, revision and missed promise are timestamped; previous value retained in event |
| Tenant isolation | Buyer, seller, unrelated user, rider and admin boundaries tested |
| Inventory | Reservation/accept/reject/expire/cancel do not oversell or double-deduct stock |
| Browser | In-app tracking works without push; push click opens correct order; no reliance on unsupported buttons |
| Migration | Fresh install, upgrade from current main, RLS/grants, backfill and rollback/restore rehearsal |

Run the focused scripts first, then the wider CI suite:

```bash
bun run test:commercial-reliability
bun run test:notifications
bun run test:web-push
bun run test:notification-buttons-browser
bun run test:tenant-isolation
bun run lint
bun run build
```

Add focused tests for the cron scheduler and dispatcher if no existing test seam covers them. Use mocked provider calls and a disposable database for lease, idempotency, transaction and RLS tests. Do not run destructive migration tests against production.

## 9. Observability and operational limits

Emit structured, low-cardinality logs for each scheduled run:

- job name, scheduled timestamp, duration, checked count, claimed count, sent/accepted count, retry count, exhausted count and error class;
- never log message bodies, Telegram chat IDs, push endpoints, auth tokens, order addresses, buyer phone numbers or notification secrets.

Alert on sustained oldest-due age, growing pending backlog, repeated provider rejection, unexpected zero processing, and high lease-expiry rates. Track p50/p95 dispatch latency and Worker CPU. Keep logs distinct for Telegram provider delivery and Web Push provider acceptance.

Initial operational defaults:

- Telegram: current page size 10, concurrency 5, 8-second provider timeout, five attempts and 15/30/60-minute capped backoff.
- Web Push: current four-attempt limit and 15-minute retry delay; bounded scan page and concurrency must be selected after checking Worker CPU and provider behaviour.
- Order event writes: synchronous in the same transaction as the status transition; push delivery is asynchronous after commit.
- No new Queue, Durable Object or third-party notification vendor is required for this first implementation. PostgreSQL rows, existing Worker cron and current delivery leases are sufficient to establish correctness. Re-evaluate Cloudflare Queues only if measured backlog/throughput requires it.

## 10. Rollout plan

### Wave 1 — Telegram retry repair

- Deploy only the dedicated endpoint and 15-minute schedule wiring.
- Keep daily sweep schedule unchanged.
- Observe at least one full day of due-message age, retry counts and Worker execution.
- Roll back the new cron call independently if it causes unexpected load; do not revert the retry policy or persisted message history.

### Wave 2 — explicit push intent and dispatcher

- Apply additive push-intent migration after staging validation.
- Deploy dispatcher and migrate current push call sites.
- Start with existing notification types and no content changes.
- Verify that in-app-only notifications remain in-app-only and that crash recovery works.
- Enable SYSTEM/order push only after order event transactions are ready.

### Wave 3 — order aggregate reconciliation and event foundation

- Port the order aggregate and inventory logic onto current main.
- Review security, stock ledger, payment honesty, buyer/seller permissions and all migrations.
- Add event history and accepted promise transitions.
- Keep the buyer/seller tracking UI behind a rollout gate until end-to-end tests pass.
- Pilot pickup first if courier assignment is not yet operational; do not display courier/rider statuses without an actual actor/workflow.

### Wave 4 — delivery-linked notifications

- Add event-specific buyer/seller messages, one evolving order card, deadline reminders and exception choices.
- Keep notification action screens usable when push is disabled or unsupported.
- Only after reliable delivery data exists, calculate seller on-time and fulfilment reliability metrics.

## 11. Acceptance criteria

This plan is complete when:

- Telegram retry work is attempted on the 15-minute cadence without running daily maintenance every 15 minutes.
- A notification with explicit push intent cannot be lost between database commit and scheduled recovery.
- In-app-only notifications are never accidentally pushed.
- SYSTEM/order notifications can be delivered and retried using the same bounded dispatcher.
- Order status changes and append-only events commit atomically and idempotently.
- Accepted promises are explicit, revisioned and never fabricated from estimates.
- Buyer/seller data isolation and runtime-only database access are verified.
- Migrations are additive, tested on disposable databases and have not been applied to production without approval.
- CI and browser regressions pass; no production deployment is implied by this plan.

## 12. Explicit non-actions in this planning commit

- No application code changed.
- No Prisma schema or migration changed.
- No production database was queried for writes or migrated.
- No Worker configuration or cron schedule was deployed.
- No order branch was merged.
- No live notification or message was sent.
- No PR was opened.

This document is the implementation contract for the next engineering wave, not evidence that the work has already shipped.
