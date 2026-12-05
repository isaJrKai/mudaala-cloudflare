# Mudaala account deletion and data-retention policy

**Status:** Proposed engineering policy for review; not yet a published legal policy.
**Applies to:** User-initiated account deletion and associated personal/business records.
**Release rule:** Do not enable irreversible deletion changes until the production PostgreSQL schema, migration ledger, backup, and restore path have been independently verified.

## 1. Principles

1. A person's account identity and their historical business records are different things.
2. Deleting an account must not silently erase financial, stock, dispute, moderation, or legally required records.
3. Retain only records with a defined operational, safety, dispute-resolution, accounting, or legal purpose.
4. Remove or irreversibly anonymize direct identifiers when they are no longer needed.
5. Never preserve a usable credential, contact route, or ability to sign in after account deletion.
6. Do not promise that all data disappears immediately where backups, legal retention, dispute holds, or third-party delivery systems require a controlled expiry period.
7. Record the deletion request, decision, completion status, exceptions, and retention basis without retaining unnecessary personal details.

## 2. Proposed treatment by data class

| Data class | Examples / current location | Proposed deletion treatment | Important constraint |
|---|---|---|---|
| Account credentials | User.phone, User.email, User.passwordHash, Session, OAuth and verification challenge tables | Revoke all sessions and external links; remove password and verification credentials; remove or replace direct contact identifiers | No post-deletion login or account recovery |
| Public shop identity | BusinessProfile, Listing, ShowroomItem, ShopShowroom, ProductCollection, shop tags and media | Unpublish and remove public catalogue/profile content unless a documented dispute or legal hold applies; delete owned media after references are reconciled | Preserve other shops' references and shared assets |
| Financial/business history | Sale, SaleItem, StockMovement, affiliate conversion and payment snapshots | Retain the minimum transaction facts required for accounting, disputes, fraud prevention, or legal obligations; detach or pseudonymize account identity and redact contact details | Never cascade-delete a recorded sale or stock movement merely because the user account is deleted |
| Buyer/seller conversations | Enquiry, messages, wholesale conversations and contact tokens | Revoke contact tokens; remove direct identifiers and message content where no continuing dispute or legal purpose exists; retain a minimal case record only when justified | Preserve the other participant's lawful records and access rights |
| Trust and safety | Report, PolicyViolation, AppealCase, AuditLog, AuditActor | Retain append-only audit event facts with opaque actor references; detach account identity on deletion; review the purpose and retention basis before defining an expiry | Event integrity and active appeals/disputes must survive identity deletion |
| Notifications and subscriptions | Notification, PushSubscription, MerchantGrowthEvent | Delete pending notifications, push endpoints and unnecessary behavioural events | Push endpoints are credentials and must be revoked |
| Analytics | Listing/shop daily aggregates and derived metrics | Retain only non-identifying aggregates where re-identification risk is acceptably low and purpose remains valid | Do not preserve raw viewer identifiers as a substitute for analytics |
| Files and backups | Supabase object storage, quarantine media, database backups, operational logs | Delete owned objects after reference reconciliation; expire backup copies under a documented backup-retention schedule; redact logs where feasible | A backup expiry is not the same as immediate deletion from the live database |

## 3. Required deletion workflow

1. Re-authenticate the account owner (current implementation requires the password).
2. Create a deletion-request record with a non-PII request identifier, requested time, policy version, and status.
3. Place the account in a non-login, non-publishing state immediately; revoke all sessions, OAuth links, push subscriptions, API/linking tokens, and pending verification challenges.
4. Inventory dependent records across all relations before mutating anything. Classify each as delete, retain, or anonymize.
5. In one reviewed transaction, anonymize retained financial/business records and sever identity references without destroying transaction snapshots or stock movements.
6. Remove public shop/catalogue content and personal media where no hold applies.
7. Resolve affiliate dependencies explicitly: conversions and settled/recorded commercial facts must survive; open offers and partnerships may be ended; Restrict relations must not be bypassed with forced deletion.
8. Remove unnecessary contact details from enquiry and wholesale records while preserving the minimum evidence needed for an active dispute or legal hold.
9. Delete external objects and revoke integrations using idempotent, retryable jobs. Failed object cleanup must be visible and resumable.
10. Mark the request complete only after reconciliation counts and exceptions are recorded.
11. Expire backup copies and transient logs according to their published retention schedules.

## 4. Data ownership and storage map (initial)

| Store | Data held | Primary access boundary | Follow-up needed |
|---|---|---|---|
| Supabase PostgreSQL via Prisma/Hyperdrive | Account/contact data, sessions, shops, listings, enquiries, notifications, sales, stock, affiliate/wholesale and moderation records | Server-side application database role; route-level authorization and ownership checks | Verify live catalog, grants, RLS policies, migration ledger and production row counts with read-only access |
| Supabase object storage | Listing/shop media and private upload quarantine objects | Signed, short-lived upload URLs; owner-prefixed keys; moderation before public promotion | Inventory buckets, object keys, retention, orphan cleanup and backup coverage |
| Cloudflare Durable Objects | Shared rate-limit buckets and hashed limiter keys | Worker binding; keyed HMAC identifiers | Confirm configured pepper rotation and operational retention/eviction |
| Cloudflare Worker / application logs | Operational errors and request/runtime diagnostics | Platform/operator access | Audit redaction and retention; never log raw session tokens, passwords, OTPs or full payment credentials |
| Browser storage and cookies | HttpOnly session cookie; opt-in preview Bearer token compatibility may exist in browser app storage | Same-origin cookie policy; Bearer compatibility is environment-gated | Confirm production has Bearer fallback disabled and preview token cleanup on sign-out |
| Derived analytics | Daily listing/shop aggregates and product/price snapshots | Aggregate read paths and merchant ownership filters | Document aggregation granularity, re-identification risk and retention periods |

This map is an initial code/schema inventory, not proof that every production copy, integration, backup, or log destination has been discovered.

## 5. Current implementation gap

The current DELETE /api/account route requires the password and anonymizes Report.reporterId and AuditLog.actorId. A temporary preflight now blocks deletion when the account has recorded sales, stock movements, business-product stock records, supplier catalogue items, affiliate offers/partnerships/conversions, wholesale programmes/applications/partnerships, merchant enquiries, ad campaigns, appeal cases, or policy violations, leaving all rows intact and returning HTTP 409 for a support-assisted review. Accounts without those records can still follow the existing User cascade; this does not yet implement the complete retention policy above. Affiliate relations include both Cascade and Restrict, and the final outcome depends on the complete relation graph and existing rows.

**Do not treat the current route as compliant with this proposed policy.** The implementation must be redesigned after the complete relation graph and live database state are inspected. Do not solve the problem by blindly changing every foreign key to SetNull or by disabling referential integrity.

## 6. Release acceptance criteria

- [ ] Complete relation-by-relation inventory of all User descendants and user-referenced relations.
- [ ] Explicitly identify financial, stock, affiliate, wholesale, dispute and audit records that survive deletion.
- [ ] Add a deletion-request lifecycle and non-login tombstone/anonymized identity design.
- [ ] Verify no retained row contains direct identifiers unless an approved retention basis requires them.
- [ ] Test account deletion with zero sales, sales + stock movements, affiliate conversions, wholesale applications, open enquiries, active disputes and media.
- [ ] Test concurrent requests, retry after partial object deletion, and idempotent completion.
- [ ] Verify the other party's records and access are not accidentally erased.
- [ ] Run migration and restore drills against an isolated production-like database.
- [ ] Publish the reviewed user-facing privacy/account-deletion wording before release.

No production rows have been modified. A separate read-only aggregate profile of monetary values and session-ID formats is recorded in PRODUCTION_SECURITY_HARDENING.md; it contains no individual user or session values.


## Provider-backed media retention gate

Account deletion collects and removes listing, business-profile, collection-cover and showroom image URLs after the database transaction. Provider-backed `MerchantMedia` rows and active `MediaUploadIntent` rows currently block self-service deletion with HTTP 409. This prevents a user cascade from erasing the owner record while leaving Cloudflare Stream or private/public storage objects orphaned. Support must review object deletion, retention and any shared/public derivative before anonymization is approved.
