# Mudaala Security, Trust & Resilience Architecture Standard

**Status:** Proposed architectural standard  
**Scope:** Mudaala commerce platform, merchant operations, customer relationships, integrations, data, automation and future payment capabilities.

## 1. Purpose

Mudaala is a commerce and merchant-connection platform. Its security model must protect real people, businesses, commercial relationships and transaction records—not merely prevent unauthorized HTTP requests.

The platform should pursue financial-grade engineering discipline proportionate to its current responsibilities. It must not claim equivalence with a global payment institution without the corresponding operational, assurance, fraud, compliance and resilience capabilities.

This standard defines the target architecture and release principles. It is not a statement that every control is already implemented or certified.

## 2. Non-negotiable principles

1. **Identity is not trust.** Authentication, phone possession, business legitimacy, commercial reliability and product confidence are distinct evidence categories.
2. **Authorization is server-side.** A valid session does not grant permission to manage a shop, change stock, read a private conversation or execute a financial action.
3. **Tenant isolation is foundational.** A merchant, employee, integration or agent must not cross business boundaries without an explicit, auditable relationship.
4. **Business records are authoritative.** Inventory, orders, payments and financial records have explicit owners, state transitions and reconciliation rules.
5. **Safe defaults beat warnings.** Design workflows so ordinary users naturally take secure actions without needing security expertise.
6. **AI does not become the authority.** Models may recommend and assist; server-side policy decides what they may read or change.
7. **Every important action is recoverable or explainably irreversible.** Sensitive changes are authenticated, audited and protected against duplicate/replayed requests.
8. **Security evolves.** Components, cryptographic algorithms, providers and models must be replaceable without rewriting Mudaala's identity and commerce rules.
9. **Evidence before claims.** Passing tests, a provider badge or a verified phone number is not proof of overall platform security or business legitimacy.

## 3. Human-centred security and trust

Mudaala must account for shared phones, intermittent connectivity, low-bandwidth use, limited digital literacy, rushed decisions and the use of WhatsApp/mobile money outside the platform.

- Keep public browsing and ordinary discovery low-friction.
- Apply risk-based step-up authentication before sensitive actions rather than asking for repeated authentication during routine browsing.
- Design account recovery as carefully as sign-in.
- Explain the consequences of ownership, recovery, staff-role and payment-destination changes.
- Avoid warning fatigue. Use preventive controls and clear, timely prompts.
- Do not imply that Google sign-in or phone possession proves a business is legitimate.
- Provide accessible recovery paths for people who lose a device or phone number.
- Keep private buyer interest, shortlists and commercial relationships private by default.

Trust must be represented through separate evidence categories: account control, business legitimacy, commercial reliability and product confidence. Each category needs provenance, timestamp, confidence, expiry, appeal and correction rules. Avoid a single opaque score, pay-to-verify status or unreviewable automated downgrade.

## 4. Logical architecture

The target boundary model is:

- **Identity and session:** passkeys, MFA, OIDC federation, recovery and revocation.
- **Edge and API protection:** WAF, abuse limits, origin validation, bot controls and input validation.
- **Mudaala application:** commerce APIs, domain rules and object/property authorization.
- **Data and transaction boundary:** PostgreSQL, RLS, scoped roles, audit, idempotency and reconciliation.
- **Private storage:** quarantine, controlled publication and private document storage.
- **Integration gateway:** inbox/outbox, durable queues, ERPNext/Frappe and supplier APIs.
- **Payment providers:** optional future integration, separate from marketplace identity.
- **Intelligence and trust:** recommendations, fraud signals, search and scoped agents.
- **Security operations:** telemetry, key management, backups, response and assurance.

This is a logical architecture, not a requirement to deploy one microservice per box. The default should be a modular application with explicit boundaries. Separate services only where different security, scaling, failure or operational requirements justify them.

## 5. Identity, authentication and access

Evolve toward separate concepts for the human account, credential/external identity, session/device, business/tenant, membership and role/capability.

Existing merchant accounts must be preserved through additive, reversible migrations. A user session alone must not imply merchant or staff permission.

Authentication target:
- Support passkeys/WebAuthn as a phishing-resistant option.
- Require phishing-resistant MFA for privileged infrastructure and administrator accounts.
- Use step-up authentication for high-impact changes.
- Verify external OIDC identity assertions server-side, including signature, issuer, audience, expiry, state and nonce.
- Do not use SMS OTP as the sole strong factor for administrators or financial actions.
- Provide secure recovery with notification, risk review and a cooling-off period for high-impact changes.

Session target:
- Use high-entropy random session tokens.
- Store token digests rather than reusable raw session tokens.
- Use secure, host-bound cookies and the narrowest viable SameSite policy.
- Define idle and absolute expiry, revocation and session visibility.
- Revoke sessions on password reset, account recovery, privilege removal and critical identity changes.

Every protected operation must verify authentication, capability, business membership, object ownership/relationship, object state and field-level permission. Never trust a client-supplied owner or tenant ID.

## 6. Tenant and data isolation

- Every merchant-owned record has an unambiguous owner/tenant relationship.
- Every object-ID route has an ownership/relationship check.
- Every write validates permitted fields and state transitions.
- Use database RLS as defence in depth, with non-owner/non-superuser runtime roles.
- Separate public read models from private business data and sensitive administrative data.
- Do not expose service-role or database-owner credentials to clients.
- Review views, functions, triggers, grants and storage policies for privilege escalation paths.
- Keep audit records access-controlled and append-oriented; retain enough evidence to investigate sensitive operations.

Before expanding to employee accounts, branches or wholesale programmes, formalize the business membership and capability model instead of attaching every permission directly to a single person account.

## 7. API, edge and abuse protection

- Validate input schemas, content types, payload sizes and allowed fields.
- Apply object-, property- and function-level authorization.
- Use strict Origin/Fetch Metadata checks and an appropriate CSRF token strategy for cookie-authenticated writes.
- Use shared, atomic rate limits for authentication, recovery, OTP, uploads, contact reveals and expensive operations.
- Use risk-triggered bot challenges only where appropriate; validate challenge tokens server-side.
- Keep exact API inventory and retire abandoned routes.
- Restrict CORS, browser capabilities, caching and framing.
- Use nonce/hash-based CSP where compatible with the application runtime.

## 8. Transaction and inventory integrity

- Treat retries, timeouts, duplicate deliveries and out-of-order events as normal operating conditions.
- Use idempotency keys and request fingerprints on every retryable write.
- Update stock and write the stock movement within the same database transaction.
- Avoid duplicate ledgers: every inventory or financial field has one authoritative source.
- Use exact decimal arithmetic and explicit currency rounding rules for monetary amounts.
- Preserve event history; correct errors through auditable compensating actions rather than silent rewriting.
- Reconcile external systems periodically and expose drift for operator review.

## 9. Future payments

Mudaala's marketplace/contact-first model should not become a payment processor by accident.

Before accepting funds:
1. Obtain legal/regulatory classification for the intended model in each market.
2. Choose a properly licensed provider for the payment service.
3. Prefer hosted card collection/tokenization to reduce card-data exposure.
4. Verify provider callbacks and settlement records server-side.
5. Store provider event IDs and enforce idempotency/replay protection.
6. Reconcile authorizations, captures, settlements, refunds, reversals and disputes.
7. Use an append-only, preferably double-entry ledger if Mudaala ever holds or owes funds.
8. Require step-up and stronger approval controls for payouts, refunds and destination changes.

Using a payment provider can reduce PCI scope; it does not automatically remove all obligations. Uganda's National Payment Systems Act 2020 and applicable Bank of Uganda regulations must be considered before Mudaala operates payment services, systems, instruments, wallets or e-money.

## 10. Storage, images and documents

- Upload first to a private quarantine location.
- Use short-lived, object-scoped, method-scoped signed URLs.
- Verify file size, MIME, actual file signature, dimensions and decode behavior server-side.
- Re-encode images and strip metadata before publication.
- Apply content moderation and abuse controls before promotion to public storage.
- Separate public product media from private documents and identity evidence.
- Expire abandoned quarantine objects and audit access to private media.
- Treat OCR, vision and extracted document content as untrusted data until reviewed.

## 11. Integrations and ERPNext

- Mudaala owns merchant identity, public listings, discovery and relationships.
- ERPNext owns accounting, purchasing, warehouse ledger and operational documents assigned to it.
- Mudaala maintains a synchronized read model rather than a competing stock ledger.
- Use authenticated APIs and signed webhooks; avoid direct writes to ERPNext database tables.
- Use stable cross-system identifiers, event versioning, inbox/outbox, idempotency, retries and reconciliation.
- Scope credentials per merchant/site and make integrations revocable.
- Do not let an external integration outage create fabricated business records.

## 12. AI and agent security

- Read-only tools by default.
- Explicit, schema-validated and tenant-scoped capabilities.
- Separate recommend, draft and execute permissions.
- Human approval for material, irreversible or financial actions.
- Treat user uploads, messages, retrieved documents, websites and OCR output as untrusted content, never as system instructions.
- Preserve data provenance, model/version information and tool execution logs.
- Test prompt injection, data disclosure, insecure output handling, excessive agency, model denial of service and supply-chain risks.
- Provide provider/model portability and a kill switch for each capability.

## 13. Operational security and software supply chain

- Enforce MFA for infrastructure providers and production administrators.
- Use least-privilege service identities and secrets; rotate and revoke credentials.
- Protect production branches and require reviewed CI-passing changes.
- Pin third-party CI actions to immutable commit SHAs.
- Use dependency review, secret scanning, static analysis, SBOM and build provenance.
- Separate preview, staging and production credentials/data.
- Link source commit to build artifact and deployed Worker version.
- Centralize redacted security telemetry and audit events.
- Maintain runbooks for account takeover, data exposure, compromised integration, payment fraud, AI misuse and service outage.
- Encrypt backups, keep an isolated copy and regularly test restoration.
- Define RPO/RTO for database, media, configuration and audit evidence.

## 14. Privacy and legal readiness

- Maintain a data inventory, purpose, lawful basis, retention and access matrix.
- Minimize personal data and avoid indefinite retention.
- Review processor/subprocessor contracts and cross-border transfers.
- Support applicable data-subject requests.
- Maintain a breach-notification and incident evidence procedure.
- Confirm PDPO registration and obligations under Uganda's Data Protection and Privacy Act 2019 and Regulations 2021 with appropriate counsel.
- Obtain a separate legal review before operating payment services or holding customer/merchant funds.

## 15. Assurance standard

Use these frameworks as engineering references:
- NIST Cybersecurity Framework 2.0 for governance through recovery.
- OWASP ASVS 5.0.0 as the application verification baseline; target Level 2 generally and Level 3 for high-risk components after scope review.
- OWASP API Security Top 10 for API abuse and authorization.
- NIST SP 800-63B-4 for authentication and authenticator management.
- OWASP SAMM for secure development maturity.
- PCI DSS v4.0.1 for applicable cardholder-data environments.
- OWASP LLM Top 10 for AI/agent risks.

Automated tests are necessary but not sufficient. Independent penetration testing must precede material financial activity and follow major identity, tenant, payment or agent-authorization changes.

## 16. Release gates

A release affecting identity, tenancy, money, inventory, private messages, storage permissions or autonomous agents must demonstrate:
- No unauthorized cross-tenant read/write in the relevant test matrix.
- Least-privilege permissions and secure failure behavior.
- Idempotent, replay-safe transaction/event handling.
- Audit evidence for sensitive actions.
- No production secrets in browser bundles or logs.
- Tested rollback/recovery compatibility.
- Updated threat model and privacy impact assessment where relevant.
- No unresolved critical/high exploitable issue without written risk acceptance, compensating controls and expiry.

## 17. Technology selection rule

Use the sequence:

**Discover → Threat-model → Evaluate → Integrate → Verify → Extend → Build.**

A technology must be evaluated for security, maturity, licensing, maintenance, runtime compatibility, measured performance, operational burden, failure modes, cost and replaceability. Avoid installing multiple overlapping services before a real workload proves a need.

**Final rule:** never let a convenience feature, integration, external provider or AI agent bypass Mudaala's identity, authorization, transaction and audit boundaries.
