# Mudaala Incident Response, Monitoring & Recovery Standard

**Status:** Proposed operational standard  
**Scope:** Cloudflare Workers, application, Supabase/PostgreSQL, storage, identity, integrations, payment capabilities and user communications.

## 1. Objective

Security is not complete when prevention works. Mudaala must detect abnormal activity, contain it, preserve evidence, restore trustworthy service and communicate clearly with affected people.

A dashboard with logs is not an incident-response programme. A backup artifact is not proof of recoverability. Every alert and recovery procedure needs an owner, test and dated evidence.

## 2. Signal and telemetry policy

### Events to record
- Authentication: login success/failure, recovery request/success, credential or phone change, new session, session revocation.
- Authorization: denied cross-tenant/object access, privilege changes and unusual exports.
- Merchant operations: ownership, price, availability, contact and listing changes.
- Media: upload intent, validation result, moderation decision, publication, deletion and quota event.
- Integrations: credential failures, signature failures, delivery retries, replay attempts and reconciliation drift.
- Payments (when introduced): state transitions, provider event IDs, refunds, disputes, reversals and settlement exceptions.
- Infrastructure: deployment, configuration change, secret rotation, database migration, backup, restore and access to production evidence.

### Data minimisation
- Never log passwords, OTPs, reset codes, session tokens, Cookie or Authorization values, raw card data, PINs or signed storage URLs.
- Redact or omit sensitive request headers before persistence and export.
- Prefer opaque request IDs and keyed/digested identifiers to raw phone numbers and customer identities.
- Do not record private buyer shortlist, enquiry content or business intelligence unless needed for a defined purpose.
- Set retention by data category and legal/operational need; restrict access to logs and audit evidence.
- Separate security evidence from ordinary product analytics.

### Dashboards
At minimum maintain:
- Availability, latency, error rates and Worker CPU/runtime outcomes.
- Auth abuse, reset/OTP rate, session anomalies and recovery changes.
- Authorization denials and cross-tenant test results.
- Database pool saturation, query errors, backup age and restore status.
- Storage/quarantine size, orphan count, moderation failure and upload quotas.
- Integration delivery backlog, webhook signature errors and reconciliation exceptions.
- Deployment version, rollout percentage, rollback and configuration drift.

## 3. Alert catalogue

Every alert must define signal, threshold, owner, severity, acknowledgement target, escalation and safe containment action.

| Alert | Example signal | Initial response |
|---|---|---|
| Account takeover | New device plus sensitive change; unusual recovery | Revoke sessions, protect account and verify user |
| Credential stuffing | Abnormal failure burst across identities | Apply shared limits, block abusive source and monitor collateral lockouts |
| Tenant isolation | Unexpected authorization success in a negative test or anomaly | Contain affected route, preserve evidence, assess data access |
| Privilege change | Administrator or merchant role changes unexpectedly | Revoke privilege, require step-up and investigate |
| Secret exposure | Secret found in repo/log/client or suspicious use | Revoke/rotate, invalidate dependent sessions and audit usage |
| Upload abuse | Quota surge, parser errors or moderation anomalies | Pause affected upload path and quarantine suspect objects |
| Payment anomaly | Duplicate, reversed or unmatched provider event | Pause affected workflow, reconcile with provider and prevent duplicate fulfilment |
| Data integrity | Restore mismatch, missing objects or suspicious updates | Stop destructive jobs and initiate recovery runbook |
| Service degradation | Elevated errors, CPU terminations or queue backlog | Assess blast radius and roll back/disable affected feature |

Do not page operators for every ordinary 4xx. Thresholds must distinguish hostile activity, product mistakes and infrastructure faults.

## 4. Incident severity and response lifecycle

Suggested severity model (final values/response targets must be owner-approved):

- **SEV-1:** confirmed or strongly suspected cross-tenant breach, credential/secret compromise, material financial fraud, widespread data loss or critical service outage.
- **SEV-2:** localized account takeover, exposure of sensitive merchant/customer data, payment integrity issue or sustained core workflow degradation.
- **SEV-3:** bounded abuse, isolated upload/moderation issue, non-critical integration failure or suspicious activity without confirmed impact.
- **SEV-4:** low-risk anomaly, policy improvement or isolated user report without material security impact.

Lifecycle:
1. Detect and acknowledge.
2. Assign incident lead and technical owner.
3. Preserve evidence; note UTC timestamps and relevant version/configuration.
4. Contain the smallest safe boundary.
5. Determine affected users, data, tenants and systems.
6. Eradicate root cause and rotate/revoke credentials as needed.
7. Restore trustworthy service and verify invariants.
8. Communicate with affected users and relevant providers/regulators where legally required.
9. Complete post-incident review and track corrective actions.

## 5. Containment controls

Maintain tested, least-privilege procedures to:
- Revoke one session or all sessions for an account.
- Suspend a merchant account or restrict sensitive operations.
- Disable a compromised admin/service identity.
- Rotate database, storage, API and integration credentials.
- Pause uploads, payment initiation, webhook consumers or specific integrations.
- Disable a vulnerable route/feature without taking down all public discovery.
- Roll back a Worker deployment or migrate traffic to a known-good version.
- Preserve logs and backups before cleanup.

Every emergency switch must have an owner, authorization path, audit record and restoration condition.

## 6. Recovery objectives and backups

Approve a target Recovery Point Objective (RPO) and Recovery Time Objective (RTO) for each critical class:

| Data/service class | RPO target | RTO target | Evidence |
|---|---:|---:|---|
| Merchant identity and ownership | Owner-approved | Owner-approved | Isolated restore and login/ownership checks |
| Listings, showroom and catalogue | Owner-approved | Owner-approved | Referential integrity and public read test |
| Enquiries and commercial conversations | Owner-approved | Owner-approved | Message/relationship integrity test |
| Media objects | Owner-approved | Owner-approved | Object hash, size, MIME and reference consistency |
| Payment records (future) | Owner-approved | Owner-approved | Provider reconciliation and ledger replay |
| App configuration and secrets | Owner-approved | Owner-approved | Controlled rotation/restoration rehearsal |

Do not invent RPO/RTO based on a vendor's advertised availability. Derive targets from the cost of losing data and the time the business can tolerate disruption.

### Backup controls
- Database and object storage must be backed up as separate recoverable assets.
- Encrypt before off-account storage; protect encryption keys separately.
- Keep a dedicated read-only export identity where possible.
- Verify object counts, sizes and SHA-256 hashes before packaging.
- Store recovery manifests, schema/version information and role/grant metadata.
- Restrict artifact access and set retention/review periods.
- Monitor backup age and alert when a scheduled run is missed.
- Preserve application and infrastructure configuration needed to reconnect services.
- Never put live secrets in a backup manifest or ordinary logs.

### Restore drill
- Restore into an isolated environment, never over production.
- Decrypt and verify package integrity.
- Restore database schemas and roles/grants.
- Restore object bytes to a non-production bucket/location or explicitly verify the package's object-by-object recovery procedure.
- Validate row counts, foreign keys, owner relationships, media references, MIME/size/hash and application-level journeys.
- Record RPO, RTO, gaps, operator steps and follow-up items.
- Repeat after major schema/storage changes and at an owner-approved cadence.

An isolated SQL restore alone does not prove object-store recovery.

## 7. Runbooks to prepare

1. Account takeover and lost/recycled phone.
2. Merchant/shop impersonation.
3. Cross-tenant access or sensitive data exposure.
4. Production secret leakage or compromised integration.
5. Malicious or malformed media upload.
6. Payment fraud, duplicate charge, late reversal or settlement mismatch.
7. Database outage/corruption and object-storage loss.
8. Cloudflare or Supabase provider outage.
9. Failed deployment or destructive schema migration.
10. Admin lockout and emergency credential rotation.

Each runbook must include detection, decision owner, containment commands/actions, evidence, customer communications, recovery sequence, verification and rollback.

## 8. Exercises and assurance

- Test critical alert delivery to the named operator.
- Simulate lost-admin access and credential rotation.
- Run restore drills with measured timings.
- Exercise account takeover and malicious upload scenarios.
- Simulate payment provider webhook replay before enabling payment integration.
- Record outcomes, gaps, owners and due dates.
- Retest fixes rather than closing tasks on documentation alone.

## 9. Release gates

- Alert delivery works end-to-end.
- No sensitive authentication/payment/storage values are retained in logs.
- Incident owners and escalation paths are known.
- Critical runbooks are actionable.
- RPO/RTO are approved and tested by restore drill.
- Database and storage-object recovery are both demonstrated.
- Secret rotation and deployment rollback are rehearsed.
- All post-incident corrective actions have owners and due dates.

## 10. References

- NIST Cybersecurity Framework 2.0: https://www.nist.gov/cyberframework
- NIST Incident Response: https://csrc.nist.gov/pubs/sp/800/61/r3/final
- Cloudflare Workers Logs: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- Supabase backups: https://supabase.com/docs/guides/platform/backups
