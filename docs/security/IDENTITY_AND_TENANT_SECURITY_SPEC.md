# Mudaala Identity, Session & Tenant Security Specification

**Status:** Proposed implementation specification  
**Parent programme:** [Five-workstream security programme](./MUDAALA_SECURITY_FIRST_FIVE_WORKSTREAMS.md)  
**Scope:** Human identities, merchant membership, authentication, recovery, sessions, API authorization, database and host boundaries.

## 1. Objective

Ensure a person, session, device, merchant, employee, integration or administrator can access only the resources and actions explicitly granted to that identity. A successful login must never be interpreted as blanket permission to operate a shop or access commercial records.

The design must retain Mudaala's low-friction discovery model: shoppers can browse public shops and listings without an account. Stronger verification is introduced at the point where risk justifies it, not as an arbitrary barrier to browsing.

## 2. Threat model

Protect against:
- Account takeover through password reuse, phishing, OTP interception, SIM replacement, recycled numbers, stolen devices or shared browsers.
- Session theft through XSS, malicious extensions, logs, backups, database dumps or unsafe preview deployments.
- Broken object-level authorization (BOLA/IDOR), mass assignment, property-level leakage and privilege escalation.
- Merchant/employee boundary failures and accidental exposure of private buyer interest, enquiries, wholesale pricing or analytics.
- Cross-site request forgery, host confusion and alternate deployment hostnames.
- Abuse of signup, login, password reset, phone verification, contact reveal, uploads and expensive endpoints.
- Insider misuse, administrator handover mistakes and compromised integration credentials.

## 3. Identity model

Keep these concepts separate even if they initially share one application and database:

| Concept | Meaning | Security rule |
|---|---|---|
| Person account | A human's Mudaala identity | Unique internal ID; user-controlled public profile is not authorization evidence |
| Credential | Password, passkey, external identity or recovery factor | Each credential can be added, removed and revoked independently |
| Phone/email channel | Reachability and recovery destination | Verification proves current control of that channel, not legal identity |
| Session/device | One authenticated browser or client | Independent expiry, revocation and risk evaluation |
| Business/merchant | A shop or business identity | A person does not automatically own every business |
| Membership | Relationship between a person and a business | Explicit role/capability, scope and status |
| Role/capability | Allowed actions | Deny by default; server decides |
| Integration identity | ERP, PSP, messaging or automation client | Separate principal and credentials; never impersonate a human |
| Administrator | Platform-level operator | Stable internal identity, explicit permission and phishing-resistant MFA |

A future employee/multi-branch model should add business membership and scoped capabilities rather than copying permissions onto the user's profile.

## 4. Authentication and human-centred recovery

### 4.1 Sign-in
- Prefer passkeys/WebAuthn for privileged users and make them available to merchants as the experience matures.
- Maintain a usable password option while adoption and device compatibility are assessed.
- Use a maintained, memory-hard password hash and calibrated parameters appropriate to the Worker runtime. Benchmark latency and CPU cost under attack.
- Return generic errors for invalid credentials and avoid account enumeration.
- Rate-limit by trusted IP, account/channel and device-risk signals with an atomic shared authority.
- Add risk-based step-up before password/phone changes, new recovery methods, administrator actions, staff-role changes and future payment-destination changes.

### 4.2 Phone verification
- Add an explicit verification lifecycle: pending, verified, changed, revoked/expired.
- A phone submitted during registration is not verified merely because the format is valid or the account is created.
- Use cryptographically generated one-time codes, short expiry, resend cooldown, per-phone/IP/provider budgets and atomic single-use consumption.
- Store a keyed hash or equivalent protected verifier; a leaked database must not make active low-entropy codes trivial to recover.
- Notify the old channel when a phone is changed where possible; apply a cooling-off or re-authentication for high-impact changes.
- Provide recovery for a lost or recycled number that does not rely on possession of the new SIM alone.
- Keep browsing and low-risk account creation accessible; define which seller capabilities require verified contact before enabling them.

### 4.3 Recovery
- Treat recovery as an authentication protocol with its own abuse, evidence and notification requirements.
- A recovery request must not disclose whether an account exists.
- Count failures atomically and consume successful challenges exactly once.
- Revoke all relevant sessions and invalidate outstanding reset challenges after a successful credential reset.
- Notify existing trusted channels when credentials, phone or recovery factors change.
- Offer a human-assisted recovery path with evidence and appeal controls for legitimate users who lose access.

## 5. Session and browser security

- Generate high-entropy opaque session tokens.
- Store a cryptographic digest of the token at rest; compare digests in constant time where applicable.
- Use secure, host-bound, HttpOnly cookies. Choose the narrowest workable SameSite policy after confirming preview/embed requirements.
- Keep production browser authentication cookie-only unless a documented client requirement receives a separate threat review.
- Never store reusable session credentials in localStorage as the production default.
- Define idle and absolute expiry, last-used policy, session inventory, logout-current, logout-all and revocation windows.
- Revoke sessions after password reset, recovery, administrator removal, high-risk identity changes and account suspension.
- Require re-authentication or step-up for security-sensitive actions.
- Do not log cookie values, Authorization values, OTPs, reset codes or signed URLs.

### Staged migration from raw IDs to digests

A token-at-rest improvement must not break live sessions or make rollback to a compatible Worker impossible.

1. **Compatibility release:** add a nullable unique `tokenHash`, backfill current rows while retaining their existing IDs, dual-read by digest first and legacy ID second, and dual-write new sessions. This allows the previous Worker to continue reading sessions during rollout.
2. **Prove the compatibility release:** deploy it, verify all production traffic uses the digest-aware Worker, test logout/recovery/Google-linking and establish the new Worker as the rollback baseline.
3. **Hash-only cutover:** switch new sessions to unrelated random internal row IDs, keep the digest as the only credential lookup, rotate legacy row IDs after their digests are present, and make `tokenHash` non-null.
4. **Rollback boundary:** after step 3, rollbacks must target the digest-aware release, never a Worker version that expects the raw token in the primary key. Verify this explicitly in the release runbook.

Do not combine step 1 and step 3 in one deployment. A destructive ID rotation before the compatibility release is fully active can invalidate browser sessions or make a rollback fail.

### CSRF and origin integrity
- Check every state-changing browser request.
- Reject malformed, opaque, null and untrusted Origin values.
- Use Fetch Metadata as a second signal and use a CSRF token where Origin/Fetch Metadata is insufficient for a supported client.
- Maintain an exact allowlist for explicitly supported preview origins; never trust wildcard suffixes on shared multi-tenant hosting domains.
- Server-to-server clients must authenticate using a distinct mechanism; missing Origin must not be treated as proof of trust.
- Test the real production, preview and alternate-host routes.

## 6. API authorization

Every protected handler must establish all of the following before reading or mutating a resource:

1. **Actor:** verified server-side session or service principal.
2. **Capability:** permission for this operation.
3. **Business relationship:** active membership or ownership where relevant.
4. **Object relationship:** the requested object belongs to or is explicitly shared with the actor.
5. **State:** the object is in a state where the operation is allowed.
6. **Fields:** only permitted fields can be read or changed.
7. **Context:** rate limit, step-up, approval or audit requirement is satisfied.

Rules:
- Never trust client-supplied owner IDs or tenant IDs.
- Scope database queries by authenticated actor/membership, not just object ID.
- Return a non-disclosing not-found response for foreign objects where revealing existence is unnecessary.
- Validate allowed fields to prevent mass assignment.
- Keep public reads intentionally separate from private records.
- Background jobs must carry a server-issued tenant and actor context, not accept arbitrary client-supplied context.
- Search, vector retrieval, exports, analytics, notifications, conversations and storage are all authorization surfaces.

Maintain a route matrix containing route, method, actor, capability, tenant scope, fields, denial response, rate-limit class, audit event and tests.

## 7. Database defence in depth

- Keep migration/owner credentials separate from the application runtime role.
- Keep the runtime role non-superuser and without BYPASSRLS.
- Revoke unnecessary schema, table, sequence and function privileges after dependency analysis.
- Enable RLS on exposed tables and design policies for the actual access model.
- A policy that permits the trusted runtime role broad access is not per-merchant isolation; the application must still enforce ownership. For high-sensitivity data, evaluate tenant-aware RLS or narrower database roles.
- Protect views, SECURITY DEFINER functions, triggers, storage APIs and default privileges.
- Keep public read models separate from private business records.
- Ensure database connection pooling does not leak transaction-scoped tenant context between requests.
- Test with the real runtime role as well as anon/authenticated direct API roles.

Do not rush a sweeping RLS rewrite. First inventory routes, grants, query patterns, background jobs and transaction boundaries; then prototype, test, migrate additively and rehearse rollback.

## 8. Infrastructure and deployment identity

- Require phishing-resistant MFA for infrastructure administrators and access to production secrets.
- Use separate least-privilege credentials for production, preview, CI, database migrations, storage and external integrations.
- Protect branches, require review and security CI, scan secrets/dependencies and maintain an SBOM.
- Keep production and preview credentials distinct.
- Enforce the canonical public host only after mapping actual dependencies on alternate Worker hostnames, OAuth callbacks, webhooks, mobile clients, printed QR links and saved browser sessions.
- Redirect public GET page requests only where safe; return an explicit migration response for API clients rather than redirecting authenticated API calls blindly.
- Retire alternate hostnames in stages and observe residual traffic before disabling them.

## 9. Verification matrix

| Test class | Positive case | Negative case |
|---|---|---|
| Login | Valid credential creates one session | Wrong/unknown credential returns generic response |
| Session | Valid cookie accesses permitted resource | Expired/revoked session cannot be reused |
| Recovery | Valid one-time challenge resets password | Replayed, expired and concurrent duplicate challenge fails |
| Tenant | Merchant accesses own data | Other merchant cannot read/write/delete/export |
| Properties | Actor changes permitted fields | Owner, role, status or financial fields cannot be mass-assigned |
| CSRF | Same-origin state change succeeds | Foreign/null/malformed Origin and cross-site request fails |
| Rate limit | Requests within budget work | Concurrent burst cannot exceed budget |
| Admin | Explicit administrator can perform approved action | Ordinary user or removed admin is denied |
| Integration | Scoped service identity can perform intended action | One integration cannot impersonate another or access unrelated tenant |
| Recovery | User can recover through approved process | Lost phone or SIM possession alone cannot take over account |

## 10. Release gates

- 100% of sensitive routes have an authorization rule and negative test.
- Cross-tenant access tests pass for API, search, export, background work and storage.
- Production shared rate limiting has concurrency proof and fail-closed outage behavior.
- Session revocation and recovery are tested.
- Privileged infrastructure identities enforce phishing-resistant MFA.
- No critical secret/token/OTP appears in client bundles or logs.
- Database grants and RLS policies have been reviewed with the actual runtime role.
- Hostname retirement is dependency-mapped and reversible.
- Migration, rollback and production-safe verification are documented.

## 11. References

- OWASP API Security Top 10: https://owasp.org/API-Security/
- OWASP ASVS 5.0.0: https://asvs.owasp.org/
- NIST Digital Identity Guidelines: https://pages.nist.gov/800-63-4/
- FIDO Alliance passkeys: https://fidoalliance.org/passkeys/
- Supabase database security: https://supabase.com/docs/guides/database/secure-data
