# Mudaala notification reliability, seller activation and order-event foundation

**Status:** implementation plan only  
**Base:** current `main`  
**Branch:** `plan/notification-dispatch-order-events-current-main`  
**Scope:** scheduled enquiry retries, durable notification dispatch, seller notification activation, and the first order/event schema foundation.  
**Non-goals:** merging the stale commerce-order branch wholesale, redesigning the entire inbox, introducing a new messaging vendor, or deploying to production as part of this planning change.

## 1. Current-main facts verified before planning

- `wrangler.jsonc` schedules the custom Worker every 15 minutes (`*/15 * * * *`).
- `custom-worker.ts` runs Growth Coach and supplier-restock reviews on that schedule, but calls `/api/cron/sweep` only at 03:00 UTC.
- `src/app/api/cron/sweep/route.ts` currently calls `retryPendingEnquiryMessages(10)`. Consequently, the existing Telegram enquiry retry policy is effectively serviced by the daily sweep rather than by the 15-minute Worker cadence.
- `src/lib/enquiry-delivery-policy.ts` already defines a five-attempt maximum, 15/30/60-minute capped exponential backoff, a batch maximum of ten and concurrency of five. `src/lib/enquiry-delivery.ts` already uses database claims and 30-second leases. Preserve these controls.
- `Notification` is the canonical in-app record and already stores push attempt state, a lease and delivery result. `PushSubscription` stores user-owned browser endpoints. `deliverPushNotification` sends to the user's registered endpoints.
- `pushRetryWhere()` in `src/lib/notification-policy.ts` currently retries only `GROWTH` and `SOCIAL` categories. A future `SYSTEM` order notification must not be assumed retryable merely because it exists.
- The current notification centre and Settings contain `PushNotificationControl`; shop onboarding does not. `ShopSetupDialog` is currently dismissible and its dismissal is remembered locally.
- `GET /api/profile` derives a five-item shop checklist (photo, description, area, hours, WhatsApp) from `shopChecklistFor()`. `PUT /api/profile` creates the BusinessProfile and welcome notification.
- Current `main` has `Sale`, `SaleItem` and `SaleConfirmation`, but no `Order` or `OrderEvent` model. A recorded sale is not a customer order and must not be repurposed as one.
- Existing browser-push setup has real platform constraints: iOS/iPadOS requires an installed PWA; unsupported browsers and denied permission need explicit guidance. The test endpoint correctly warns that provider acceptance is not proof the operating system displayed the alert.

## 2. Target architecture

Keep three responsibilities distinct but coordinated:

1. **Domain event:** an authoritative business transition, such as an order being accepted or ready for pickup.
2. **In-app notification:** the durable user-facing record with a stable deduplication key and a deep link.
3. **Channel delivery:** browser push (and the existing Telegram enquiry-message outbox) with attempts, leases, provider outcomes and retry scheduling.

The business transition and its `OrderEvent` plus in-app `Notification` intent must be committed atomically. External network delivery happens after commit. A scheduled dispatcher must recover work if the Worker stops between commit and send.

Do not push every state change. Persist the order timeline, update the order card, and send an alert only when the user needs to act, a commitment changes, or an exception occurs.

## 3. Workstream A — make Telegram enquiry retries genuinely 15-minute

### Changes

- Add a dedicated authenticated cron route, e.g. `POST /api/cron/enquiry-delivery`, which validates `x-cron-secret` with the same timing-safe pattern used by the existing sweep.
- The route calls `retryPendingEnquiryMessages(ENQUIRY_DELIVERY_BATCH_SIZE)` and returns bounded counts (checked, sent, pending, failed). It must not return message bodies, chat IDs, tokens or raw provider errors.
- Call that endpoint on each existing 15-minute scheduled Worker invocation in `custom-worker.ts`.
- Remove the retry call from `/api/cron/sweep`; retain listing expiry, expiring-soon notices, price snapshots, retention cleanup and Telegram intake cleanup in the daily sweep.
- Keep the current DB claim predicate, lease, max attempts, backoff, ten-row cap, concurrency five and provider timeout. Do not reset attempts or reschedule existing messages during deployment.
- Ensure a failure in this new endpoint is logged with a bounded error and does not silently masquerade as a successful delivery run. Keep the existing daily maintenance path independent.

### Tests

- Unit tests for the retry policy remain exact: 15, 30, 60, then capped 60 minutes; attempt five is terminal.
- Route tests: missing secret -> 503; incorrect secret -> 403; correct secret -> bounded result; no provider secrets or recipient identifiers in output.
- Worker schedule tests: retry endpoint is called on every 15-minute event; daily sweep is called only at 03:00 UTC; the retry endpoint is not accidentally gated behind the daily condition.
- Delivery regression tests: two concurrent sweeps cannot claim/send the same message; expired leases can be reclaimed; not-yet-due and terminal rows are untouched; provider timeout/error schedules the next attempt; success clears lease and retry timestamp.
- Run existing `test:commercial-reliability` and all relevant TypeScript/lint/build checks.

## 4. Workstream B — one explicit notification dispatcher and retry contract

### Schema and policy

Add an additive Boolean field to `Notification`, e.g. `pushDeliveryRequested Boolean @default(false)`. This is an explicit channel intent, not a user preference and not a claim that a device displayed the alert.

- Existing notifications default to `false`; do not backfill historical in-app-only rows into push.
- Existing Growth/Social behavior remains compatible during rollout.
- Extend the retry selector so a `SYSTEM` notification is eligible only when `pushDeliveryRequested = true`. Preserve the existing Growth/Social compatibility path until all current creation paths are audited and migrated.
- The dispatcher must be able to claim an explicitly requested `NOT_ATTEMPTED` notification with zero attempts. Today zero attempts deliberately means “in-app only”; the explicit flag distinguishes an intentional first push from an inbox-only record.
- Keep the existing attempt cap, 15-minute retry interval, 30-second lease and stale-row age bound. Decide and document whether no-subscription notifications are terminal or remain eligible after a device is later connected; do not create an unbounded retry loop.
- Use stable idempotency/deduplication keys scoped to the recipient and domain event.

### Application service

Create one notification application service (name to be selected after code search) that:
- validates the same-origin action destination;
- persists the in-app notification with `pushDeliveryRequested` set only when a push is intended;
- supports transaction participation so the caller can write the domain event and notification in one DB transaction;
- dispatches after commit, while leaving a recoverable pending state for the scheduled retry sweep;
- never sends provider requests inside a database transaction;
- records aggregate outcomes without leaking subscription endpoints or provider secrets.

Keep `EnquiryMessage` Telegram delivery as its own provider-specific outbox. Do not merge chat message delivery into the browser notification table.

### Scheduled recovery

- Extend the existing bounded notification retry sweep to select explicitly requested first attempts plus eligible failed/partial attempts.
- Include explicitly requested `SYSTEM` notifications; do not broaden the selector to every new notification.
- Add metrics/log counts by category and result (claimed, accepted, partial, failed, no subscriptions, not claimed), with no user PII.
- Use an order-level push tag in the payload later, once the order card experience is implemented, so repeated status alerts can update one device notification rather than flood the tray. Keep each event in the in-app timeline.

### Tests

- In-app-only notification never reaches push.
- Explicit SYSTEM push is sent once and is recoverable if the process dies after DB commit but before provider send.
- Duplicate event / retry invocations do not create duplicate notifications or concurrent sends.
- Partial multi-device delivery and invalid endpoint cleanup are retained.
- SYSTEM notifications are retried only with explicit intent; existing Growth/Social tests remain green.
- Action URLs remain allowlisted and user-scoped.
- Existing notification lifecycle semantics (read, snooze, archive, dismiss, complete, restore) remain unchanged.

## 5. Workstream C — seller notification activation is part of shop completion

### Product rule

A seller's shop is not **setup-complete / operationally ready** until at least one browser/device push subscription is registered to the seller's account. The seller must see the value, deliberately enable alerts, and complete a test-send step. Do not falsely claim that the OS displayed a test: the push provider's HTTP acceptance is the strongest server-verifiable result.

This is a shop-completion gate, not a reason to delete or lose a seller's profile. A seller can save shop details and return to finish setup, but the shop checklist and “ready” state remain incomplete until notification activation succeeds.

### UX and behavior

- Add a persistent notification-activation step to first-run seller onboarding and the shop checklist; it must not be hidden only in Settings or the notification centre.
- Make the explanation concrete: “Turn on alerts so you know when a buyer messages you, an order needs your attention, or something important changes in your shop.”
- Put the enable action behind a clear user tap so browser permission is requested in a valid user gesture. On success, create/update the existing `PushSubscription` record and send the existing rate-limited test alert.
- The step remains visibly incomplete until a subscription is persisted and the test endpoint accepts the test. Refreshing, signing in again, or opening another tab must not reset a successful state.
- Do not store a device permission claim based only on a local React state value. Derive readiness from server-side subscription state, with browser capability/permission reported separately by the client.
- If permission is denied, explain how to change it in browser/site settings; do not repeatedly trigger a prompt that the browser will suppress.
- On iPhone/iPad, show the existing Safari → Share → Add to Home Screen → open installed Mudaala instructions, then let the seller enable push.
- If the browser is unsupported or VAPID is not configured, keep the checklist honest and show the in-app inbox as a fallback, but do not mark push activation complete. Provide a clear “try another supported device” path.
- Do not make the setup modal dismissible in a way that marks the shop complete. “Later” may close the immediate dialog, but a persistent checklist/banner must remain until completion.
- Reuse `PushNotificationControl` and existing subscription/test endpoints; do not create a second push implementation.

### Implementation touchpoints

- `src/lib/shop.ts`: extend the shop-readiness contract without pretending a pure profile-only helper can know browser permission.
- `GET /api/profile`: include a server-derived notification readiness value based on at least one current `PushSubscription` for the authenticated seller.
- Client onboarding/checklist: combine server subscription readiness with current-browser capability and permission state. Keep those facts distinct.
- `src/components/commerce/push-notification-control.tsx`: expose a typed status callback or a small reusable activation variant rather than duplicating the subscription flow.
- `src/components/commerce/shop-setup-dialog.tsx` and the account/shop checklist: add the persistent requirement.
- `src/app/api/push-subscriptions/route.ts`: preserve ownership checks, endpoint validation, key-pair validation and safe upsert/delete semantics.
- Review the welcome-push call in `src/app/api/profile/route.ts`; it must use the shared notification service after the notification record commits.

### Migration/backward compatibility

No new seller-specific table is required for the first version if readiness is derived from existing `PushSubscription` rows. Existing shops with no registered subscription become “notification setup needed” rather than being deleted, hidden or silently marked complete. Grandfathering must not turn missing push into success; existing sellers see the same clear activation step on their next seller visit.

### Tests

- Existing shop profile and public shop behavior is unchanged by an incomplete notification step.
- Checklist is incomplete when there is no subscription and complete only when server-side subscription exists and the client reports this device can complete setup.
- One subscription on another device is represented honestly; current-browser permission is not inferred from server state.
- Denied, default, unsupported, iOS-not-installed, VAPID-missing and transient-network states all have distinct, actionable UI.
- Successful setup survives reload/sign-in; removing the final subscription makes the readiness state incomplete again.
- Test alert rate limiting and endpoint ownership are preserved.
- Browser E2E covers desktop Chromium and real iOS/iPadOS installed-PWA testing before release.

## 6. Workstream D — order and immutable event foundation

### Current-main constraint

There is no `Order` model in current `main`. Existing `Sale` is a seller-recorded completed/voided sale with buyer confirmation and stock movements. Do not rename it, retrofit it into a cart/checkout order, or attach fulfilment states to it.

The historical `feat/commerce-orders-inventory` branch is a source of domain research only. Reconcile individual concepts against current main; do not merge that divergent branch wholesale.

### Minimum additive domain foundation

Port/reconcile the minimum viable order aggregate first, then add a typed event relation in the same reviewed migration:

- `Order`: stable ID/reference; seller/user and optional authenticated buyer references; buyer contact and delivery/pickup details as bounded snapshots; currency and exact-decimal monetary totals; fulfilment method; current status; seller acceptance and expiry timestamps; promised fulfilment/delivery window; created/updated timestamps. Guest checkout remains possible, so buyer user ID must not be mandatory.
- `OrderItem`: immutable product/title/variant/quantity/unit-price snapshots, with carefully defined references to the canonical product and seller offer. Do not create duplicate product identities for each shop offer.
- `OrderEvent`: FK to Order; typed event name; prior/new status; actor type and nullable actor ID; occurredAt; idempotency key unique within the order; bounded JSON metadata for non-sensitive operational details; createdAt. Index by `(orderId, occurredAt, id)` and by event type/time for operational queues.
- Keep event rows append-only at the application layer. Status changes and their event insert must happen in the same database transaction. No event may be emitted for a failed transition.
- Do not store payment credentials, raw secrets, unnecessary buyer identity or private message content in event metadata.
- Do not invent courier integration. Fulfilment method must distinguish buyer pickup, seller delivery and third-party delivery, while rider assignment/tracking can be added when a real provider/workflow is selected.
- Do not create a generic polymorphic event table with unvalidated `entityType/entityId`; the first event foundation is explicitly order-scoped and FK-backed.

### First event vocabulary

Start with only transitions supported by the first order workflow, for example:
`ORDER_PLACED`, `SELLER_ACCEPTED`, `SELLER_DECLINED`, `PAYMENT_RECORDED` (only when an actual payment evidence path exists), `PREPARATION_STARTED`, `READY_FOR_PICKUP`, `DISPATCHED`, `DELIVERY_DELAYED`, `DELIVERED`, `BUYER_CONFIRMED_HANDOVER`, `CANCELLED`, `EXPIRED`, `DISPUTED`.

Treat this as a proposed registry, not permission to expose every transition immediately. Only enable event types whose business rule, actor authority and UI exist.

### Notification mapping

- Buyer: order received; seller accepted/declined; seller needs buyer input; fulfilment ready/dispatched; material delay or exception; delivery/handover confirmation request.
- Seller: new order requiring acceptance; acceptance deadline approaching; preparation at risk; buyer response needed; delivery exception.
- Avoid a push for every internal state mutation. Every event remains visible in the order timeline; only actionable milestones and exceptions create push intents.
- Create the OrderEvent and its Notification intent atomically. Dispatch after commit through Workstream B.
- Stable dedupe key should include order ID + event ID + recipient ID + notification purpose.
- Add a consistent order-level push `tag` so the device tray can replace/update the current order alert. Do not remove historical events from the in-app order timeline.

## 7. Migration and rollout strategy

Use an expand-first, backward-compatible rollout. No production migration or deployment is part of this planning branch.

1. **Preflight:** confirm current `main` SHA, inspect all Notification creation/delivery call sites, current migration naming/SQL conventions, generated Prisma client expectations, order branch diffs and exact status transitions. Check for existing pending Telegram messages and current subscription rows without modifying them.
2. **Migration A — notification intent:** add `Notification.pushDeliveryRequested BOOLEAN NOT NULL DEFAULT false` and the minimal index needed for the retry selector. Keep old rows false. Validate the default on a populated copy before deployment.
3. **Code A — dispatcher compatibility:** deploy code that understands the new column and continues the existing Growth/Social behavior. Add explicit SYSTEM intent, shared service and retry sweep. Ensure old application code can coexist during the deployment window; if not, split schema and code into separate releases.
4. **Migration B — orders:** add Order, OrderItem and OrderEvent tables with foreign keys, unique idempotency constraints and indexes. Use exact decimal columns for money and explicit bounded strings for status/event names. No backfill from Sale rows: a historical Sale is not evidence of a customer Order.
5. **Code B — order transition service:** implement transactionally guarded transitions, append-only event insertion and notification intent creation. Start with a narrow order lifecycle. Keep the feature dark until migration and API/UI tests pass.
6. **Seller activation rollout:** introduce server-derived subscription readiness and the persistent seller setup gate. Existing shops are not removed or automatically labelled ready. Roll out the onboarding gate after browser tests and VAPID configuration checks pass.
7. **Enablement:** enable the first order event notifications behind a server-side feature flag or equivalent existing configuration mechanism. Observe delivery and order-event consistency before broadening event types.

For every migration:
- generate the SQL from the reviewed Prisma schema and inspect it;
- test both a clean database and a database upgraded from the immediately previous migration;
- assert columns, defaults, indexes, unique constraints and foreign keys in PostgreSQL;
- run `prisma validate`, `prisma generate`, `prisma migrate deploy` in CI against a disposable PostgreSQL 17 service;
- test rollback/recovery expectations. Prefer forward corrective migrations; do not rely on destructive rollback of customer order history;
- never run `db push` against production as a substitute for reviewed migrations.

## 8. Regression and release gates

### Automated

- `npm run test:commercial-reliability`
- `npm run test:notifications`
- `npm run test:web-push`
- `npm run test:notification-buttons-browser`
- `npm run test:merchant-growth` (shop checklist/Growth Coach behavior)
- new cron route + Worker schedule tests
- new dispatcher intent/retry/idempotency tests
- new shop activation state tests
- new Order transition + OrderEvent transaction/authorization tests
- `npx prisma validate`, `npx prisma generate`, migration deploy on disposable Postgres 17
- `npm run lint`, TypeScript check, OpenNext Worker build, existing PR validation workflow

### Required manual/device verification

- Seller first-run: shop profile can be saved; notification requirement remains visible until completed.
- Seller permission flow: fresh browser permission prompt appears only after explicit tap.
- Seller denied permission: instructions are useful and no false completion is shown.
- iPhone/iPad: install PWA, enable, send test, verify real device display; also test denied and unsupported states.
- Multi-device: second browser subscription does not erase the first; removing one device does not mark seller unready if another remains.
- Buyer/seller notification links open the correct authenticated order or enquiry.
- Order event timeline and notification dedupe remain consistent after duplicate requests and Worker retries.
- Telegram enquiry messages retry on the 15-minute cadence and are not dependent on the 03:00 UTC maintenance job.
- Daily expiry, expiring-soon, price snapshot and retention jobs still run at their existing daily schedule.

### Production release gates

Do not deploy until:
- VAPID public/private pair is verified in the target Worker environment;
- the 15-minute scheduled trigger and cron secret are verified;
- migration has passed on a production-like restored copy;
- exact-head CI is green;
- live smoke confirms one controlled test seller can subscribe and receive a test alert;
- no unintended push is sent to users with only in-app notifications;
- retry counts, lease recovery and order event/notification consistency are observable;
- deployment and rollback/forward-fix owner are agreed.

## 9. Recommended implementation sequence

1. Telegram retry endpoint + Worker cadence + daily-sweep separation.
2. Notification push-intent field + shared dispatcher + SYSTEM retry support.
3. Seller notification activation gate integrated with shop checklist/onboarding.
4. Order/OrderItem/OrderEvent additive schema and migration.
5. Transactional order transition service + a narrow first lifecycle + event-to-notification mapping.
6. Full regression, device verification, staged enablement and production observation.

This sequence repairs the existing delivery weakness first, establishes reliable channel dispatch second, makes seller responsiveness a shop-completion requirement third, and only then introduces order events that can safely drive buyer/seller notifications.
