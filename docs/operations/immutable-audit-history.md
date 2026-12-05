# Immutable audit history

**Status:** Engineering control and operational procedure, not a published legal policy.

## Data model and deletion

Audit events store an opaque `actorRef`, never a direct account identifier. `AuditActor` is a separate identity mapping. Account deletion removes the account and the foreign-key action sets the mapping's `userId` to NULL; event facts and actor reference remain unchanged. System-generated events have no actor reference.

The legacy `actorId` field is an ingestion-only compatibility bridge for rolling deployments. The insert trigger resolves it to an opaque mapping and clears it before persistence. New application writers use `auditActorRef` and write `actorRef` directly. Remove the bridge only after old Worker versions are no longer able to send legacy events.

## Integrity and permissions

- Audit events are append-only. A database trigger rejects UPDATE and DELETE, independently of application checks. The event-to-actor foreign key uses RESTRICT so deleting an actor mapping cannot mutate historical events.
- The `mudaala_runtime` role receives SELECT and INSERT on `AuditLog`, not UPDATE or DELETE.
- The runtime role receives SELECT and INSERT on the pseudonymous actor mapping; it cannot alter or remove attribution mappings directly.
- Account deletion uses foreign-key `ON DELETE SET NULL` to detach the account while retaining the mapping and event.
- Direct API roles have no access to either table; admin access is server-side and authenticated.

## Evidence export and access

The admin audit page is the online reader. CSV evidence export is available from `/api/admin/audit/export?days=30` for a bounded date window (1–93 days, default 30). Exports contain event ID, timestamp, actor display label, action, target type/ID and reason; they exclude metadata and credentials. Responses are no-store, spreadsheet formula cells are escaped, and the route rejects exports exceeding 10,000 events. Store downloaded evidence in an access-controlled location.

## Retention and privacy review

No automatic purge is configured. Events remain available while there is a legitimate trust-and-safety, security, fraud, dispute, operational or legal purpose. This is not a blanket legal promise of indefinite retention: the data owner must review purposes and applicable retention obligations before setting a fixed expiry schedule. Any future retention change must account for active appeals, dispute holds, export integrity, backups and applicable privacy obligations.

Audit metadata should contain operational facts only. Do not put names, phone numbers, emails, credentials, session tokens, payment secrets or message bodies in metadata. The migration removes the known historical `accountName` metadata field. Review any newly proposed metadata field for necessity before release.
