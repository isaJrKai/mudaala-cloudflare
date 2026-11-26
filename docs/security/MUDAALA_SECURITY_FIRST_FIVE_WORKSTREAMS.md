# Mudaala Security-First Architecture & Five-Workstream Release Programme

**Status:** Architecture and audit baseline; implementation not yet approved  
**Date:** 2026-11-27  
**Repository baseline:** `isaJrKai/mudaala-cloudflare`, branch `main` at review time  
**Production database:** Supabase project `Mudaala` (PostgreSQL 17, eu-west-2)  
**Production domain:** `https://mudaala.store`

> This document defines a security target and an evidence-led programme. It is not a certification, penetration-test report, legal opinion, or claim that Mudaala currently has PayPal-equivalent controls. No production configuration, schema, customer record, payment flow, or secret was changed during this review.

## 1. Security objective

Mudaala should aim for financial-grade security outcomes appropriate to a commerce platform serving merchants and buyers: **prevent, detect, contain, recover, protect users, and continuously adapt**.

“PayPal-grade” is a maturity ambition, not a stack choice or a claim of equivalence. The programme should use risk-based verification grounded in:

- NIST Cybersecurity Framework 2.0 for governance, identification, protection, detection, response and recovery.
- OWASP ASVS 5.0.0 as the application-security verification catalogue. Target Level 2 across the application, with Level 3 requirements selected for high-impact controls such as authentication, authorization, sensitive administration and payment boundaries.
- OWASP API Security Top 10 for object-level authorization, authentication, resource consumption, sensitive business flows and server-side request risks.
- NIST Secure Software Development Framework for secure engineering and supply-chain controls.
- PCI DSS 4.0.1 only to the extent Mudaala's eventual payment design stores, processes, transmits or can affect payment-card account data. Hosted/tokenized provider flows can reduce scope but do not eliminate all responsibilities.
- Uganda's National Payment Systems Act, 2020 and current Bank of Uganda regulations/guidance before Mudaala performs any regulated payment activity.

The programme is not “add more security products.” It is a system of explicit trust boundaries, least privilege, secure defaults, tested failure modes, observable operations and evidence-based release decisions.

## 2. Product, human behaviour and trust

Security must fit how people actually use the product. Mudaala must support a broad range of devices, network conditions, digital literacy and business practices without assuming every user has a private smartphone, stable data, or a single permanent phone number.

Design for these scenarios and validate them with real users:

- A merchant and employee share a phone or browser session.
- A user changes SIM cards, loses a phone, replaces a handset or loses access to an old number.
- A buyer receives a convincing but false mobile-money payment screenshot.
- A seller is impersonated through a copied shop name, photo, WhatsApp number or QR poster.
- A merchant accidentally exposes private customer conversations, wholesale pricing or analytics.
- A buyer is pressured to move a conversation off-platform and pay before confirming the seller.
- A user ignores security warnings because previous alerts were noisy or confusing.
- A compromised employee account or browser session is used to change prices, contact details or payout instructions.
- A malicious listing, image or message attempts to manipulate a moderation or AI workflow.

### 2.1 Do not collapse trust into one badge

Keep separate, explainable evidence dimensions:

1. **Identity confidence:** what control of an account, phone number or external identity has actually been demonstrated.
2. **Business legitimacy:** evidence that a shop corresponds to a real business or trader, with clear verification scope and review date.
3. **Commercial reliability:** observed fulfilment, responsiveness, complaint handling and repeat trade, with protection against manipulation.
4. **Product confidence:** listing completeness, image provenance, stock freshness and buyer feedback.

A verified phone is not proof of legal identity. A verified identity is not proof of product authenticity. A successful past sale is not a guarantee of a future sale. Trust signals must state what was checked, when, by whom or by what process, and what they do not guarantee.

### 2.2 Human-centred security rules

- Use secure defaults and progressive disclosure; do not make ordinary browsing unnecessarily difficult.
- Explain the consequence of a sensitive action in plain language before confirmation.
- Use step-up authentication for high-impact actions rather than interrupting every low-risk action.
- Make session/device visibility and account recovery understandable on low-end mobile devices.
- Provide a clear path to revoke lost-device sessions.
- Never rely on a user recognizing a sophisticated phishing message as the primary control.
- Design alerts to be actionable, rate-limited and non-shaming; repeated generic warnings train users to ignore them.
- Do not publicly expose a merchant's private competitor shortlist, customer relationship data or internal trust-review notes.

## 3. Current-state evidence and limitations

### 3.1 Verified during this review

- The connected Mudaala Supabase project is active and reports PostgreSQL 17 in eu-west-2.
- The inspected public schema contains 57 application tables; all 57 had Row Level Security enabled.
- The `anon` and `authenticated` roles had explicit deny policies on the inspected application tables.
- The `mudaala_runtime` role is not a superuser, does not have `BYPASSRLS`, and cannot create roles or databases.
- The runtime role has broad `USING (true)` / `WITH CHECK (true)` application policies on many application tables. This means RLS currently prevents direct client-role access but does not independently enforce per-merchant row ownership for the trusted runtime role. Correct API authorization and tenant-scoped Prisma queries are therefore critical.
- The Supabase security and health advisors returned no lint findings at inspection time. The performance advisor reported 53 unused-index informational findings; these are not security vulnerabilities and should not be deleted without query evidence.
- The storage buckets inspected were `mudaala-photo-quarantine` (private) and `mudaala-photos` (public), each with an 8 MiB file limit and JPEG/PNG/WebP MIME allowlist.
- The inspected storage schema returned no RLS policies. The current upload path uses server-held S3-compatible credentials and short-lived signed object URLs; this must be treated as a separate access-control design and verified against the deployed credentials and object permissions.
- The upload signing route requires a seller session, applies IP and user limits, accepts only JPEG/PNG/WebP, caps originals at 8 MiB and previews at 250 KiB, and writes to a private quarantine prefix.
- The upload-completion route checks key ownership/prefix, metadata, size, MIME and file signatures, runs image moderation, and only then promotes the object to the public photos path. Moderation failure is fail-closed.
- The authentication implementation uses opaque random session tokens, server-side session records, salted scrypt password hashes and timing-safe comparison. Production bearer authentication is intended to be disabled; production should remain cookie-only.
- The application has a request proxy that checks Origin and Fetch Metadata on state-changing API methods. The exact deployed behavior and all production origins still require automated negative/positive tests.
- The production Worker configuration in the repository declares a Cloudflare Durable Object rate-limit binding, a shared-rate-limit requirement, Worker observability, and the canonical app origin.
- The current product model is direct buyer-to-merchant contact. No integrated payment-provider route was found in the inspected API paths.

### 3.2 What these checks do not prove

These checks do not establish that every route has correct object-level authorization, every production Worker version has the expected bindings, every secret is correctly scoped, every upload is safe to decode, every backup can be restored, alerts reach an operator, or an attacker cannot exploit a business-logic race. A clean database advisor is not a penetration test.

The repository contains a prior identity-abuse architecture review. Its findings must be reconciled against the latest code and deployed configuration rather than copied forward as current facts. In particular, the latest code contains a Durable Object rate limiter and conditional password-reset updates; production behavior still needs a deployed-runtime and concurrency proof.

## 4. Target architecture and trust boundaries

Keep the existing Next.js/Cloudflare Worker + Supabase/Postgres architecture as a modular application unless evidence justifies a separate service. Do not introduce microservices merely to make a diagram look enterprise-grade.

### 4.1 Logical layers

1. **Public experience:** anonymous discovery, shop pages, listings, contact handoffs. Public access is deliberate and read-scoped.
2. **Identity and session boundary:** registration, sign-in, account recovery, session issuance/revocation, administrator identity.
3. **Application authorization boundary:** server-side identity resolution, role/capability checks, tenant ownership, object-level authorization and field-level permissions.
4. **Data boundary:** PostgreSQL, runtime DB role, RLS, storage buckets, backups, audit evidence and data retention.
5. **Integration boundary:** payment providers, ERPNext, messaging, email/SMS and external APIs. Each integration gets a distinct service identity and narrow permissions.
6. **Perception and intelligence boundary:** image/OCR/AI processing, vector retrieval, agents and automated recommendations. Untrusted inputs never become trusted instructions.
7. **Operations boundary:** CI/CD, deployment approvals, secrets, logs, alerting, incident response and restore procedures.

### 4.2 Tenant isolation

- Derive the active merchant/user from the verified server session. Never trust a client-supplied `userId`, `merchantId`, owner ID or tenant header as proof of access.
- Every ID-taking route must prove that the object belongs to the authenticated actor or that a narrowly defined role grants access.
- Return a non-disclosing 404 for foreign objects where revealing existence is unnecessary.
- Enforce field-level permissions for private contact details, internal notes, wholesale pricing, analytics, moderation evidence and customer relationship data.
- Keep direct Supabase Data API access denied unless a documented feature needs it.
- Retain RLS as defense in depth. Evaluate transaction-scoped database identity and tenant-aware RLS for high-sensitivity tables. Do not introduce session variables or policy changes until connection-pool behaviour, transaction boundaries, background jobs and migration/rollback have been proven.
- Test two or more tenants against every read, create, update, delete, export, search, storage and background-job path. Cross-tenant access is a release blocker.
- Audit privileged service-role usage; never expose service-role or storage secrets to browser bundles.

## 5. Workstream 1 — Secure the existing platform

**Objective:** make identity, authorization, sessions, API boundaries, database access and deployment credentials defensible against account takeover, tenant escape and privilege escalation.

### Existing foundation

- Server-side opaque sessions and scrypt password hashes.
- Session expiry and revocation after password reset.
- Generic invalid-credential and reset responses.
- A production-intended cookie-only authentication path.
- Origin/Fetch Metadata checks for state-changing API requests.
- A Durable Object rate-limit implementation with hashed keys, bounded 256-shard routing and fail-closed production selection in code.
- Explicit deny policies for direct client roles and a non-BYPASSRLS runtime DB role.

### Required work

**Identity and recovery**
- Make phone verification an explicit state; account registration must not imply verified phone ownership.
- Design OTP issuance, resend, expiry, attempt count, one-time consumption, provider delivery and anti-enumeration as one state machine.
- Use conditional writes/transactions to make reset and verification attempts race-safe.
- Apply independent IP, account/phone and provider-cost budgets to issuance and verification.
- Use passkeys/WebAuthn as a phishing-resistant option, prioritising administrators and high-impact merchant actions. Retain accessible recovery for users who cannot use passkeys.
- Treat SMS as a reachability/recovery factor, not the strongest privileged factor.
- Define a lost-phone/recycled-number process that cannot be defeated by number possession alone.

**Sessions**
- Keep production browser auth cookie-only unless a separately reviewed use case proves otherwise.
- Verify the production cookie's SameSite, Secure, HttpOnly, Path, Domain and expiry settings against the actual app origins and embed requirements.
- Enforce Origin and Fetch Metadata protections on all browser state changes; test missing, null, malformed, foreign and trusted-preview origins.
- Set session lifetime by risk and device context; require re-authentication for password, phone, admin, security and future payout changes.
- Provide session revocation, logout-all, new-device notification and immediate revocation after account compromise.
- Evaluate storing a digest of session tokens at rest and migrating without silently accepting old raw tokens forever.

**Authorization and administration**
- Maintain a route inventory mapping actor, resource, operation, tenant boundary and expected denial.
- Add reusable authorization helpers and tests; do not let route handlers construct ad hoc ownership rules.
- Use stable administrator user IDs and explicit roles/permissions, not phone-number possession as durable authority.
- Require step-up authentication for admin role changes, suspensions, moderation overrides, secret/configuration changes and payment operations.
- Record actor, target, action, outcome, timestamp and safe context for sensitive operations. Restrict audit-log access and alert on anomalous changes.
- Test account suspension, role removal, phone change, account recovery and administrator handover.

**Database and secrets**
- Keep application runtime DB credentials distinct from database-owner/migration credentials.
- Ensure the runtime role has only required table/schema privileges; remove unused grants after dependency inventory and staging tests.
- Add per-tenant database enforcement where practical for sensitive records, without assuming RLS alone replaces application authorization.
- Keep secrets in Cloudflare secret bindings or a managed secret store; rotate and revoke them; never expose them through `NEXT_PUBLIC_*`, client bundles, logs or diagnostics.
- Separate credentials by environment and integration; use least-privilege storage credentials, not one all-powerful key for every subsystem.
- Add dependency scanning, lockfile integrity, secret scanning, SBOM generation and protected deployment approvals.

**Rate-limit proof**
- Load-test the Durable Object limiter across many isolates and concurrent requests, multiple keys, hot shards, cold starts, alarm cleanup, provider failure and expiry boundaries.
- Measure p50/p95 latency, cost, shard contention and storage growth.
- Confirm production Worker versions have the binding and pepper configured without reading or printing secret values.
- Do not silently downgrade security-sensitive budgets to per-isolate memory.

### Acceptance tests

- Automated cross-tenant read/write/delete/export matrix for every sensitive resource.
- Foreign Origin and cross-site state-changing browser requests rejected; legitimate same-origin requests pass.
- Concurrent OTP/reset attempts cannot exceed the allowed attempts or consume a code twice.
- Concurrent limiter bursts never exceed the defined budget.
- Revoked sessions stop working within the documented revocation window.
- Admin privilege removal takes effect immediately and has a tested recovery path.
- No production client bundle or log contains session tokens, OTPs, passwords, provider secrets or storage credentials.
- Production auth routes fail closed if required shared security infrastructure is unavailable.

## 6. Workstream 2 — Secure merchant uploads and media

**Objective:** make every uploaded object safe to store, moderate, transform, publish, serve and eventually delete.

### Existing foundation

The current product accepts JPEG, PNG and WebP photos only. It uses a private quarantine bucket and signed upload URLs, checks object ownership and metadata at completion, validates file signatures, moderates images, and promotes accepted files to a public bucket. The local upload path strips common EXIF/XMP metadata. The signed direct-to-storage path must be checked for equivalent metadata removal and safe decode/re-encode before publication.

### Required work

- Preserve the quarantine-first model. Untrusted objects must never be reachable through public URLs.
- Treat browser MIME, extension, file name, claimed dimensions and client-generated thumbnail as untrusted.
- Validate magic bytes and parse/decode the actual image with a maintained, patched decoder in an isolated processing environment.
- Re-encode accepted images into a controlled output format; remove EXIF/GPS/XMP and unnecessary metadata; normalise orientation; impose pixel/dimension limits to prevent decompression bombs.
- Apply moderation to the canonical processed image and any derivative that will be public. Fail closed when required moderation is unavailable.
- Add malware scanning where the platform begins accepting formats with meaningful payload risk (PDF, Office documents, archives, audio/video). Do not claim that image moderation is antivirus scanning.
- Keep document and video uploads disabled until dedicated validation, sanitisation/transcoding, storage, retention, moderation, cost and abuse controls are designed.
- Make upload completion idempotent. A retry must not publish duplicate objects or create orphaned records.
- Bind every pending object to the authenticated uploader, intended purpose, expected content type, byte limit and short expiry.
- Restrict signed URL scope to one key, one method, short expiry and required headers; never log signed URLs or expose storage credentials.
- Use a content-delivery domain with safe response headers, correct content types, no inline rendering for untrusted document formats, and appropriate cache policy.
- Add quotas by user, IP, shop and total storage; defend against abandoned pending objects and storage-cost attacks.
- Keep moderation decision, processor version, source hash, canonical object key, actor, timestamp and outcome as audit metadata without retaining unnecessary image content.
- Define deletion and retention: account deletion, rejected uploads, expired quarantine objects, abuse evidence and user-requested removal.
- Test malformed files, polyglots, truncated files, oversized dimensions, malformed metadata, duplicate submissions, cross-user key substitution, signed URL replay, moderation outage and cleanup failure.

### Acceptance tests

- No unmoderated or unprocessed object can be promoted to public storage.
- Cross-user object keys cannot be inspected, moderated or promoted.
- Expired/replayed upload capabilities fail.
- Canonical outputs have metadata removed and dimensions within policy.
- Rejected and abandoned objects are deleted within a measured retention window.
- Storage quotas and provider failures are observable and fail safely.

## 7. Workstream 3 — Payment infrastructure

**Objective:** support trustworthy commerce payment experiences without Mudaala accidentally assuming the legal, operational or financial responsibilities of a payment service provider.

### Product boundary

Mudaala's current model is buyer discovery and direct merchant contact. Preserve that low-friction experience. Do not introduce a Mudaala wallet, escrow, pooled funds, split payments, credit or automatic merchant payouts as a shortcut to “payments.”

### Legal and provider gate

Uganda's National Payment Systems Act, 2020 regulates payment systems, payment services, payment instruments and providers; it defines an aggregator as a provider facilitating electronic receipt and payment for goods and services. The Act restricts offering payment services or operating a payment system without the required Bank of Uganda licence. Before designing any flow where Mudaala receives, aggregates, routes, holds, settles or controls money, obtain Uganda-qualified legal advice and a written regulatory classification. A licensed PSP integration does not automatically remove every regulatory or contractual obligation from Mudaala.

### Safer staged model

**Stage A — verified payment instructions / merchant-directed payment**
- Keep payment instructions clearly attributable to the merchant.
- Label payment methods and beneficiary names transparently.
- Do not mark an order paid based on a buyer screenshot, SMS text, client redirect or merchant-entered claim alone.
- Provide buyer education against OTP disclosure, remote-control apps, fake support and payment reversal scams.
- Record only what is necessary for the buyer/seller workflow; do not store card credentials.

**Stage B — hosted provider checkout or payment request**
- Select only a provider authorised to serve the intended Ugandan merchant and transaction type.
- Verify the provider's legal entity, licence/authorisation, settlement model, supported currencies, refund/dispute handling, uptime, fees, API security, webhook semantics, data location and incident support.
- Use provider-hosted/tokenized collection so Mudaala does not handle raw card data.
- Keep provider credentials server-side and scoped by environment.
- Create an internal payment-attempt record with immutable merchant/order reference, amount, currency, provider, idempotency key and state.
- Treat browser redirects as user experience only; confirm payment from authenticated server-to-server provider events or provider status API.
- Verify webhook signatures, timestamps, event IDs and replay windows; persist the event before processing; make consumers idempotent.
- Reconcile provider settlement reports against internal records daily and surface exceptions.
- Model states explicitly: CREATED, PENDING, AUTHORIZED, CAPTURED/PAID, FAILED, EXPIRED, REFUNDED, DISPUTED and REVERSED where supported. Do not conflate authorization with settlement.
- Prevent duplicate payment, duplicate fulfilment, overpayment, amount/currency substitution and stale-event regression.
- Make refunds and disputes explicit workflows with permissions, evidence and audit trails.

**Stage C — higher-risk money movement**
- Wallets, stored value, escrow, pooled funds, split settlement, lending, credit and automated payouts are separate product/regulatory programmes. Do not ship without a dedicated legal assessment, licensed partner structure, safeguarding/ledger design, reconciliation, consumer disclosures and operational risk controls.

### Acceptance tests

- A forged browser redirect or screenshot cannot mark a payment paid.
- Invalid/replayed webhook signatures are rejected.
- Duplicate webhook delivery produces one state transition and one fulfilment.
- Provider events cannot change a terminal state incorrectly.
- Amount, currency, merchant and order references are verified server-side.
- Daily reconciliation identifies missing, duplicate, late and mismatched settlements.
- Refund, dispute and reversal paths are tested before real-money rollout.
- PCI scope is documented with the provider and qualified assessor where required.

## 8. Workstream 4 — Monitoring, incident response and recovery

**Objective:** detect attacks and operational failures early, contain them, preserve evidence and restore service and data predictably.

### Existing foundation

The repository's Worker configuration enables observability and full head sampling. This proves telemetry collection is configured in source, not that alerts, dashboards, on-call ownership, incident exercises or restore outcomes are proven. Supabase security and health advisors were clean at the inspection time.

### Required work

**Security telemetry**
- Centralise structured logs and traces across Cloudflare, application, database, storage, auth, moderation, payment and integrations.
- Correlate requests with opaque request IDs; never log raw session tokens, OTPs, passwords, card data, signed storage URLs or secret values.
- Record security events: login success/failure, reset, phone/email change, new device, session revocation, admin action, listing/contact changes, upload decisions, payment transitions, webhook failures and unusual data export.
- Alert on credential stuffing, reset/OTP abuse, unusual admin actions, cross-tenant denial spikes, mass exports, suspicious upload volume, storage-cost spikes, webhook signature failures, unusual payment reversals and repeated service-account failures.
- Build dashboards for availability, auth abuse, tenant denials, payment reconciliation, upload/moderation, queue backlog, error budget, database saturation and restore readiness.
- Define an alert owner, severity, acknowledgement target and escalation path for every alert. Avoid alert fatigue.

**Incident response**
- Prepare runbooks for account takeover, merchant impersonation, data exposure, cross-tenant access, leaked secrets, malicious upload, payment fraud, provider outage, database corruption and platform outage.
- Define who can disable sessions, rotate credentials, suspend an account/shop, disable a provider integration, pause uploads, pause payment initiation and communicate with affected users.
- Preserve relevant evidence with access controls and retention limits.
- Maintain an incident timeline and post-incident corrective-action register.
- Define customer communication principles: timely, factual, non-blaming and clear about what users should do.

**Backups and recovery**
- Document database, storage-object, configuration, secrets and code recovery separately.
- Set business-approved RPO and RTO targets for each critical data class; do not invent targets from provider marketing.
- Run scheduled restore drills into an isolated environment, not just backup-existence checks.
- Verify referential integrity between database records and storage objects after restore.
- Test recovery of secrets/configuration through documented operator procedures without exposing secret values.
- Maintain immutable/off-account copies where feasible and protect backup access with separate credentials.
- Test rollback and forward-fix decisions for schema migrations and Worker deployments.

### Acceptance tests

- Alert delivery is tested end-to-end to a named operator.
- Every critical incident class has a usable runbook and accountable owner.
- A restore drill meets the approved RPO/RTO and verifies application-level correctness.
- Storage/database restore produces no unexplained missing or orphaned customer objects.
- Secret rotation and emergency revocation are rehearsed.
- Incident simulations produce tracked corrective actions.

## 9. Workstream 5 — Independent security assessment and release approval

**Objective:** obtain evidence independent of the implementation team that the controls work against realistic attacks.

### Required assessment

- Threat-model review of the full product, including guest browsing, seller tools, admin, uploads, integrations and payments.
- OWASP ASVS 5.0.0-based application verification with risk-based Level 2 coverage and selected Level 3 requirements for high-impact boundaries.
- API authorization and BOLA/IDOR testing across all object IDs, tenants and roles.
- Authentication, session, recovery, CSRF, rate-limit and privilege-escalation testing.
- Cloudflare Worker, Supabase/Postgres, storage and deployment configuration review.
- Upload parser, metadata, moderation bypass and storage capability testing.
- Payment architecture review and provider/PCI scope review before real-money launch.
- Dependency/supply-chain and secret-exposure review.
- Independent penetration test before materially expanding financial activity and after major changes to identity, tenant isolation, storage or payment boundaries.
- Remediation verification for all critical/high findings; medium findings need a documented risk owner, deadline and compensating control.

### Release decision

A release is not approved because CI is green or an advisor has zero findings. It is approved only when:

- Scope and threat model are current.
- Critical and high exploitable findings are fixed or formally blocked from release.
- Cross-tenant tests pass.
- Sensitive state transitions are atomic and replay-safe.
- Secrets and privileged credentials are controlled.
- Monitoring, incident response and recovery have evidence.
- Payment/legal gates are satisfied for the features being released.
- Independent assessment findings are closed or explicitly accepted by an accountable decision-maker.
- Rollback, migration and customer-support plans are ready.

## 10. Future technology and architecture evolution

Future-proofing means preserving the ability to change safely, not guessing which framework or AI model will dominate.

- Keep Mudaala's business identity, merchant ownership, trust evidence, event contracts and critical state machines under Mudaala's control.
- Keep external providers replaceable behind narrow adapters and versioned contracts.
- Use schema versioning, idempotency keys, event provenance, replay protection and reconciliation for asynchronous integrations.
- Separate perception from decision-making: image/OCR output is a suggestion with confidence and provenance; a merchant confirms business facts before publication.
- Keep AI agents read-only by default. Separate recommend, draft and execute permissions. Require human approval for irreversible or financially material actions.
- Treat listings, images, messages, web pages, documents and external model outputs as untrusted input. Defend against prompt injection, cross-tenant retrieval and sensitive-data leakage.
- Enforce tenant filters before vector similarity results are returned; never rely on model instructions to protect private data.
- Log model/provider/version, tool permission, input provenance and resulting action. Keep a kill switch and revoke credentials independently.
- Review cryptographic algorithms, key sizes, TLS/provider requirements and key-rotation options periodically; maintain a migration path rather than hard-coding one provider.
- Run a quarterly technology/security horizon review and an immediate review after introducing a new payment rail, agent capability, data category or external integration.
- Adopt new technology only when measured accuracy, security, cost, latency, maintainability and operational complexity justify it.

## 11. Economics and implementation sequence

Do not buy enterprise products before the threat model and operational ownership are clear. Prioritise controls that use the current stack well. Budget for independent expertise and operational readiness; “cheap” security that cannot be tested or operated is false economy.

### Order of work

1. **P0 — establish evidence and close identity/tenant gaps:** route inventory, cross-tenant tests, CSRF/Origin tests, deployed rate-limiter proof, admin identity, reset/OTP concurrency, secret inventory and DB privilege review.
2. **P0 — upload integrity:** verify deployed quarantine configuration, implement safe image decode/re-encode and metadata sanitisation on the direct-upload path, test capability replay and cleanup.
3. **P1 — operational readiness:** alert routing, incident runbooks, secret rotation, restore drills, RPO/RTO approval and evidence dashboard.
4. **P1 — payments discovery:** legal classification, provider shortlist, provider due diligence and hosted-checkout threat model. No wallet/escrow/pooled funds.
5. **P1 — independent assessment:** external test scope, remediation, retest and signed release decision.
6. **Continuous — assurance:** regression tests, dependency review, threat-model updates, provider review and quarterly horizon assessment.

### Required artefacts

- Security asset/data-flow inventory and threat model.
- Route-to-permission matrix and cross-tenant test suite.
- Authentication/session/OTP state-machine specification.
- Storage/media pipeline and retention specification.
- Payment-provider/legal boundary assessment.
- Security dashboard and alert catalogue.
- Incident response and disaster recovery runbooks.
- Backup restore evidence.
- ASVS verification matrix and penetration-test report.
- Risk register with owner, severity, mitigation, evidence, due date and release status.

## 12. Immediate open questions requiring evidence (not assumptions)

- Which exact Worker version and environment currently serve 100% of production traffic, and does it have the Durable Object binding and required pepper configured?
- Are all deployed production state-changing routes covered by the current proxy matcher, including any alternate hostname or preview host?
- Does the S3-compatible storage credential have only the object actions and buckets required? Can quarantine objects be fetched publicly or listed?
- Does the signed-upload promotion path remove metadata and perform a safe decode/re-encode, or does it only validate headers and moderate the source URL?
- Are all tenant-sensitive route families covered by current negative tests, including exports, search, background jobs, wholesale conversations, affiliate records and analytics?
- What are the approved backup RPO/RTO targets, and when was the last successful isolated restore of both database and object storage?
- Which operator receives production security alerts, and has end-to-end delivery been tested?
- Which payment-provider model and legal classification will Mudaala use before any integrated payment feature is enabled?

These are evidence gates, not invitations to guess.

## 13. References

- Uganda National Payment Systems Act, 2020 (ULII): https://ulii.org/en/akn/ug/act/2020/15/eng%402023-12-31
- Bank of Uganda payment systems oversight and licensing framework: https://bou.or.ug/financial_infrastructure_innovation
- Bank of Uganda NPS Act and Regulations licensing FAQs: https://bou.or.ug/uploads/Frequently_asked_Questions_on_the_NPS_ACT_2020_and_the_NPS_Regulations_2021_5818aec7f5.pdf
- OWASP ASVS 5.0.0: https://asvs.owasp.org/
- NIST Cybersecurity Framework: https://www.nist.gov/cyberframework
- NIST Secure Software Development Framework: https://csrc.nist.gov/projects/ssdf
- OWASP API Security Top 10: https://owasp.org/API-Security/
- PCI Security Standards Council: https://www.pcisecuritystandards.org/
- Cloudflare Durable Objects: https://developers.cloudflare.com/durable-objects/
- Cloudflare Workers Rate Limiting: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

---

**Decision rule:** No production security migration, payment activation, or expansion of accepted upload formats should proceed from this document alone. Each change needs a focused implementation plan, tests, reviewed migration/rollback, production-safe verification and evidence recorded in the master checklist.
