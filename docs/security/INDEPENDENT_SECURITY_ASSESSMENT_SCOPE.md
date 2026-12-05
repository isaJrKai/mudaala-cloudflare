# Mudaala Independent Security Assessment Scope

**Status:** Assessor brief / request-for-proposal basis  
**Scope:** Production application, APIs, identity, tenant isolation, storage, Cloudflare, Supabase, CI/CD and future payment boundaries.

## 1. Purpose

Commission a qualified independent security provider to test realistic attack paths and verify that security controls work under production-like conditions. Internal engineering, code review, vendor security pages and CI tests are necessary but do not replace independent assessment.

Do not claim PayPal equivalence, PCI compliance or general certification from this assessment. The report must clearly identify scope, exclusions, test conditions, residual risks and retest results.

## 2. Assessor independence and selection

Select an assessor with demonstrated experience in:
- Multi-tenant SaaS and commerce platforms.
- Next.js/React API security and session design.
- PostgreSQL/Supabase RLS, views, functions and grants.
- Cloudflare Workers, Durable Objects, storage and edge deployment.
- Authentication, account recovery and business-logic abuse.
- Hosted payment integrations and PCI scoping, if payment flows enter scope.

Require a conflict-of-interest declaration, professional references, methodology, sample redacted report, tester qualifications, insurance/contract terms, secure evidence handling and clear retest pricing.

The assessor must not be the sole author and approver of the controls being tested.

## 3. Standards and methodology

Use OWASP ASVS 5.0.0 as the application verification catalogue, with Level 2 as the broad baseline and selected Level 3 verification for high-impact areas such as privileged identity, authorization, tenant boundaries and financial operations.

Supplement with:
- OWASP API Security Top 10 for API-specific threats.
- OWASP Web Security Testing Guide for web/application test methodology.
- NIST SSDF for development and supply-chain assurance.
- NIST CSF 2.0 for governance and operational maturity.
- PCI DSS requirements/scope analysis only if payment-card account data is stored, processed, transmitted or the Mudaala environment can impact its security.

The assessor should map each finding and test result to a requirement, evidence and impacted asset. Do not accept unsubstantiated "passed" percentages.

## 4. In-scope assets

- Public marketplace discovery, shop pages, product listings and public contact handoffs.
- Registration, login, password reset, external identity, sessions and account recovery.
- Seller capabilities, shop ownership, administrator access and future employee membership.
- API routes, public reads, object IDs, search, exports, notifications and background jobs.
- Wholesale programmes, applications, conversations, affiliate/MVP relationships and private commercial data.
- Upload signing, quarantine storage, image processing, moderation and public media delivery.
- PostgreSQL roles, RLS, views, functions, triggers, migrations and connection pooling.
- Cloudflare Worker settings, Durable Objects, hostnames, DNS/routes, secrets and observability.
- CI/CD, GitHub permissions, build artifacts, dependency locks and deployment controls.
- Backup storage, encryption, recovery identities and isolated restore procedures.
- Future provider integrations, webhook processing and payment state transitions when implemented.

## 5. Mandatory test areas

### Identity and sessions
- Account enumeration and credential-stuffing resistance.
- Password storage and verification.
- Session entropy, expiry, revocation, cookie settings and token storage.
- CSRF, Origin, Fetch Metadata and host confusion.
- Password reset/OTP brute force, replay and concurrent use.
- Lost phone/recycled-number and account recovery.
- Privilege changes, admin handover and step-up enforcement.

### Authorization and multi-tenancy
- BOLA/IDOR across every ID-taking route.
- Property-level authorization and mass assignment.
- Cross-tenant reads, writes, deletes, exports and search.
- Background job context and queued event replay.
- Wholesale/private conversation and relationship access.
- Storage object key substitution, access and deletion.
- Database role/grant bypass, insecure views and SECURITY DEFINER functions.

### Abuse and business logic
- Race conditions and duplicate submission.
- Inventory, pricing, offer, sale and relationship state integrity.
- Rate-limit concurrency, sharding, failover and bypass.
- Enumeration, scraping, contact spam and resource consumption.
- Merchant impersonation, deceptive trust signals and account recovery abuse.

### Media and storage
- File type confusion, parser failures and polyglots.
- Decompression bombs, excessive dimensions and resource exhaustion.
- EXIF/GPS/XMP metadata exposure.
- Signed capability replay, expiry and cross-user object access.
- Quarantine bypass, moderation bypass and partial promotion.
- Cache/CDN purge and deletion retention.

### Infrastructure and supply chain
- Worker binding/secret exposure and environment separation.
- Alternate hostname/canonical domain risks.
- Database connection credential and privilege boundary.
- Dependency vulnerabilities, lockfile and build provenance.
- GitHub branch protection, CI permissions and deployment approvals.
- Log and backup access/retention, secret redaction and incident readiness.

### Payments (only once designed)
- Regulatory/product boundary and provider integration assumptions.
- Hosted checkout and tokenization.
- Webhook signature, replay and idempotency.
- Amount/currency/merchant/order substitution.
- Duplicate charge and duplicate fulfilment.
- Out-of-order events, refunds, reversals and settlement reconciliation.
- PCI scope and responsibilities with the chosen provider/qualified assessor.

## 6. Rules of engagement and test data

- Use dedicated disposable test merchants and buyers with at least two independent tenants.
- Use synthetic data and synthetic media; no unnecessary customer records.
- No destructive load, social engineering of real customers, real-money transactions or uncontrolled denial-of-service testing.
- Agree production testing windows, rate ceilings, emergency contacts and stop conditions.
- Use least-privilege assessor accounts and time-bound access.
- Do not share production secrets or encryption keys with the assessor.
- Store evidence in an encrypted, access-controlled repository; redact tokens, phone numbers, private conversations and personal data.
- Notify Mudaala immediately if an exploitable exposure is discovered.
- Ensure testing does not leave persistent accounts, files or configuration changes.

## 7. Deliverables

1. Scope, methodology, asset inventory and exclusions.
2. Executive summary with business impact and risk posture.
3. Detailed technical findings with reproducible evidence, affected route/component, prerequisites, exploitability and impact.
4. ASVS verification matrix mapped to evidence.
5. API authorization and cross-tenant test matrix.
6. Infrastructure/configuration review.
7. Risk-ranked remediation plan.
8. Retest report showing fixed, partially fixed, accepted and unresolved findings.
9. Release recommendation and residual-risk statement.

## 8. Severity and release policy

Classify findings by exploitability, impact, exposure, required privileges, tenant count and data/financial sensitivity. Use CVSS where helpful, but do not let a numeric score replace business context.

- Critical: block release and contain immediately.
- High: block affected high-risk functionality until fixed or formally isolated with approved compensating controls.
- Medium: documented owner, remediation deadline and risk acceptance.
- Low/informational: track where they affect defence in depth or operational quality.

The Mudaala release owner must approve residual risk; the assessor reports evidence and does not make business-risk decisions on the company's behalf.

## 9. Readiness checklist

Before engagement:
- Current architecture and data-flow diagrams.
- Asset, data classification and threat model.
- Route-to-permission matrix.
- Staging environment and disposable test identities.
- Test rules/limits and emergency contacts.
- Known issues register and current control evidence.
- Restore/rollback procedure.
- Contracted confidentiality, evidence retention and deletion obligations.

## 10. Release gates

- All critical and high exploitable findings fixed or the affected capability remains disabled.
- Retest verifies remediation.
- Cross-tenant access tests pass.
- Authentication, recovery, session and API controls meet agreed ASVS criteria.
- Upload pipeline has no known quarantine or publication bypass.
- Monitoring and recovery have demonstrable evidence.
- Payment capabilities remain disabled until the legal/provider and payment-security gates are met.
- Residual risks, exclusions and approval are documented.

## 11. References

- OWASP ASVS: https://asvs.owasp.org/
- OWASP API Security Top 10: https://owasp.org/API-Security/
- OWASP Web Security Testing Guide: https://owasp.org/www-project-web-security-testing-guide/
- NIST SSDF: https://csrc.nist.gov/projects/ssdf
- NIST CSF 2.0: https://www.nist.gov/cyberframework
- PCI Security Standards Council: https://www.pcisecuritystandards.org/
