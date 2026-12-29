# Mudaala Phase 0 — production safety reconciliation

**Date:** 29 December 2026 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Main source at review:** `b3c92e572e1f29a2412b678bff625eda8a3cede1`  
**Production source recorded by the deployment workflow:** `b7479bc9b5821dd20b574997f67c4f874bdca832`  
**Decision:** the execution freeze remains active. This review updates the evidence; it does not authorise a discovery feature release.

## 1. Current production release

- The current source pointer, `ops/production-source-sha.txt`, matches `b7479bc9b5821dd20b574997f67c4f874bdca832`.
- GitHub deployment run [52530367838](https://github.com/isaJrKai/mudaala-cloudflare/actions/runs/52530367838) completed successfully (deploy workflow run #468).
- The job passed build, Prisma validation, the compatibility-bridge smoke, live app/database health, static asset propagation, cookie-bearing authentication, and the workers.dev legacy-traffic checks. The deployment rollback steps were skipped because the release smoke passed.
- Cloudflare reports Worker version **693** (`649c020a-74a9-4599-b6ae-190588e679eb`) on deployment `9dd403a5-9acd-4ce0-8dbb-cd4bc65b4ed8`, receiving **100% traffic**.
- The active version has the expected production origin and shared Durable Object rate limiter binding. The `RateLimitShard` handler is present.

This is strong deployment evidence. A direct public-site session journey and physical-device handoff are still separate acceptance tests.

## 2. Current production database boundary

Read-only inspection of the active Supabase project `xuzdkfqahshokenlgvjh` found:

- **78 public tables; all 78 have RLS enabled.**
- No table-level privileges granted directly to `anon` or `authenticated`.
- The `mudaala_runtime` role is not a superuser, cannot create roles or databases, and does not have `BYPASSRLS` or replication privileges.
- The production migration ledger includes the 26 December commerce-order event foundation and runtime privilege-hardening migrations.

The latest Supabase checks returned no critical issues. They did return warnings for mutable function search path on `prevent_commerce_order_event_mutation` and RLS init-plan performance on the two workflow-task tables, plus informational unindexed-FK and unused-index findings. These are recorded for targeted review; do not remove indexes merely because an early-stage database has not used them yet.

**Database access evidence is materially stronger and current than the November 22 snapshot.** Keep future schema changes additive, tenant-scoped, RLS-enabled, and covered by the repository's migration and isolation tests.

## 3. Current Worker reliability sample

Cloudflare Observability was queried using aggregated telemetry only; no cookie values, IP addresses, request bodies, or raw customer events were retrieved.

- Across the preceding 24-hour Worker sample, the query returned 2,339 `ok` outcomes and one `canceled` outcome. The aggregate CPU p95 was approximately **277 ms**, with a maximum observed CPU time of **800 ms**.
- For active version 693, the bounded telemetry result contained successful Worker outcomes and HTTP statuses 200, 201, 304, one 404 and one 410. It returned no HTTP 5xx status group and no `exceededCpu` outcome.
- Status `0` events were present with Worker outcome `ok`. They are not HTTP status codes and have not been treated as HTTP failures.
- Cloudflare's real-time Worker issue endpoint returned no active issue records during this inspection.

This is a useful clean sample, not proof of sustained reliability. Continue version-scoped observation after subsequent deployments and investigate any 5xx, `exceededCpu`, or unexplained cancellation cluster.

## 4. Cookie-bearing authentication

The December 29 deployment workflow installed the pinned, reviewed OpenNext cookie fix and its cookie-bearing Worker smoke step passed. The current production-source record therefore includes the fix and a successful deployment check. This closes the previously documented cookie-parser regression for the tested build and request shape; keep the test in every production deployment.

## 5. Backup and recovery — release blocker

The current production-backup workflow is **not operationally verified**:

- Workflow run [50140108109](https://github.com/isaJrKai/mudaala-cloudflare/actions/runs/50140108109) (17 December) failed at **Validate required credentials** before database or Storage export. Its log names `SUPABASE_DB_URL` as missing. Because the validation script exits on the first missing credential, this finding does not establish whether other required credentials are present.
- The backup job's schema/data dump, Storage backup, encryption and Dropbox upload steps were skipped.
- The complete Dropbox listing of `/Mudaala Production Backups` contained six recovery archives, with the latest server modification on **23 November 2026**. No later archive was present in that folder.
- The November 23 isolated restore drill is useful historical evidence, but it does not verify a current backup of the December 26 schema and latest Storage state.

**Required before the freeze can be lifted:** restore the missing GitHub Actions secret through the owner's secure settings workflow; run a fresh encrypted database and Storage backup; verify its checksums and Dropbox upload; then complete an isolated restore against the current schema and role/grant manifest. Do not copy secrets into chat or source control, export production data to an unapproved destination, or restore into production.

## 6. Privacy and owner-operation gates

- The Worker initially had persisted traces enabled at a 1% sampling rate. On 29 December, the trace setting was changed to `enabled=false` and `persist=false`; a subsequent read-back verified both values. Existing invocation logs remain enabled and persisted at a 100% sample rate, and query-string redaction remains enabled. This settings change did not create a new Worker deployment; version 693 continues to receive 100% traffic.
- The telemetry key catalogue includes a request-cookie header field. No cookie values were accessed. Disabling trace persistence reduces exposure, but does **not** establish that request-cookie headers are excluded from persisted invocation logs or settle retention. Keep this privacy review open until header logging and retention are checked. Do not add browser-level discovery identity or expand behavioural profiling before then.
- The account-level two-factor-enforcement status was not revalidated in this review. The November 27 checklist recorded it as off; an owner/security recheck is required.
- Real-phone QR scanning and call/WhatsApp handoff, plus end-to-end feedback-notification delivery, remain manual checks. They cannot be proven by a code review or an API smoke.

## 7. Phase decision and next sequence

**The execution freeze remains active. No discovery/navigation application code, production migration, runtime dependency change, or feature deployment is authorised by this reconciliation.**

Complete these gates in order:

1. Restore production backup credentials and prove a fresh encrypted backup plus isolated restore.
2. Review trace/header privacy and revalidate account MFA with the owner.
3. Complete the real-device QR/contact handoff and feedback-notification delivery checks.
4. Update the master checklist with the resulting evidence and explicitly record the release decision.
5. Only then begin Phase 1: a code-reconciled, test-backed unified search/navigation slice that reuses current product and shop search, preserves buyer guest access, and does not add a second analytics or recommendation system.

The existing feature roadmap and all production data remain unchanged by this Phase 0 review.
