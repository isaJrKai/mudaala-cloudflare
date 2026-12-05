# Mudaala Business Identity and Membership Migration Plan

**Status:** Additive migration plan; no production schema changes in this document  
**Depends on:** [Business Operating System and Sell Wholesale Architecture](./MUDAALA_BUSINESS_OPERATING_SYSTEM.md)

## 1. Current state verified in `main`

The current schema is person-centric for merchant ownership:

- `User` is the authentication identity.
- `BusinessProfile.userId` is unique and creates a one-user/one-business-profile relationship.
- `Listing.userId`, `BusinessProduct.userId`, `Sale.userId` and `StockMovement.userId` are the primary ownership scopes for seller records.
- `SupplierCatalogueItem.supplierId` references `User`.
- `WholesaleProgramme.wholesalerId` references `User`.
- `RetailerApplication.retailerId` references `User`.
- `WholesalePartnership` identifies its retailer via `retailerId`, while its supplier is inherited from its programme.
- Protected records are accessed through Worker APIs using the restricted `mudaala_runtime` database role; Supabase direct API roles are denied on the wholesale tables.
- The current identity/security specification already calls for person, business, membership, capability and integration identities to be distinct.

The migration must not assume every `User` is a business. Shoppers remain person accounts and can browse without a business membership.

## 2. Target additive schema

### Business
A stable business/tenant row with opaque ID, display/legal/trading identity references, country, status and timestamps. It must not hold secrets or depend on a mutable business name as its identity.

### BusinessMembership
A unique active relationship between a person and a business:
- `businessId`, `userId`;
- role preset;
- status (`INVITED`, `ACTIVE`, `SUSPENDED`, `REVOKED`);
- inviter/accepted timestamps as appropriate;
- created/updated timestamps;
- unique constraint on business/person;
- indexes for user-to-business and business-to-members.

### BusinessCapability
A capability enabled for a business, not an account type:
- `businessId`;
- capability code (`RETAIL_SELLING`, `WHOLESALE_BUYING`, `WHOLESALE_SUPPLY`);
- status and activation metadata;
- unique business/capability pair.

Capabilities are independently enabled. The same business can hold all three.

### BusinessProfile transition
Add a nullable `businessId` foreign key to the existing `BusinessProfile` first. Preserve `userId` and its unique constraint as a legacy compatibility/owner pointer during the first migration stages. Do not remove or repurpose it in the same deployment.

Later, after all profile and commerce routes use business membership, make `businessId` mandatory, remove the one-profile-per-user constraint, and retire the legacy owner pointer only in a separately reviewed migration.

## 3. Backfill and dual-read sequence

### Migration A — additive tables and nullable links
- Create Business, BusinessMembership and BusinessCapability.
- Add nullable `BusinessProfile.businessId` and index/unique constraint as appropriate.
- Add no required fields to existing rows.
- Do not change the semantics of `User.id`, sessions or existing owner columns.

### Backfill job
For each existing non-seed `BusinessProfile`, create exactly one Business and one ACTIVE OWNER membership for the current `userId`. Store a durable mapping or use a repeatable transaction with deterministic idempotency so reruns cannot create duplicate businesses.

Also inventory non-seed merchant records owned by users that have no BusinessProfile before migration. Do not silently discard or merge them. Resolve missing profiles using the current supported business setup flow or a documented repair path.

Do not create businesses for ordinary shoppers with no merchant-owned records.

### Migration B — dual ownership resolution
- Add a server-side `getActiveBusinessContext()` / `requireBusinessCapability()` service.
- For existing owners, resolve their legacy profile to the backfilled business and verify an ACTIVE OWNER membership.
- New business creation must write Business, OWNER membership, BusinessProfile and initial capabilities atomically.
- Legacy APIs may temporarily continue to use User IDs, but all new APIs must authorize via membership and scope records to the resolved business.
- Do not accept `businessId`, `userId` or role from request bodies as proof of access.

### Migration C — scoped record ownership
Only after route inventory and test coverage, add nullable `businessId` links to bounded models (for example BusinessProduct, StockMovement, Sale, SupplierCatalogueItem and WholesaleProgramme). Backfill using the current owner foreign keys. Add compound indexes and foreign keys. Compare counts and ownership before and after.

Migrate route groups one at a time to business-scoped queries. Keep compatibility reads until all clients, jobs and tests use the new context.

### Migration D — multi-business and legacy retirement
- Remove `BusinessProfile.userId @unique` only after the whole application no longer assumes one profile per person.
- Make `BusinessProfile.businessId` required.
- Replace legacy owner columns only after an explicit dependency audit and staged backfill.
- A user who belongs to multiple businesses must choose an active business context; every request revalidates membership and capability. Never trust a client-supplied active business ID without checking membership.

## 4. Authorization service contract

The shared server-side helper must return the authenticated person, active business, membership, role grants and business capabilities. Route handlers then request the named permission, for example:
- `requireBusinessCapability('WHOLESALE_SUPPLY')`;
- `requirePermission('wholesale.offer.manage')`;
- `requireBusinessObjectAccess({ businessId, objectId, action })`.

The exact TypeScript API can be finalized against current `src/lib/api.ts` conventions, but the semantics are mandatory:

1. authenticate the person/session;
2. resolve a business context from a server-validated selection or safe default;
3. require an active membership;
4. require the business capability;
5. require the operation permission;
6. query/update only records belonging to that business or explicitly shared through a relationship;
7. validate field allowlists and state transitions;
8. apply rate limit, audit and step-up requirements where appropriate.

External supplier/retailer relationships never create internal memberships.

## 5. Migration safety

- Never run an unbounded table rewrite in a production request.
- Capture baseline counts for profiles, listings, products, stock movements, sales, supplier items, programmes, applications, conversations and partnerships.
- Create an encrypted offsite database backup and verify restore before production schema changes.
- Use a migration that is safe for the old and new Worker during the compatibility window.
- Test against a production-like database copy using the actual `mudaala_runtime` role.
- Preserve direct API RLS denial policies and review new tables' grants/policies explicitly.
- Keep app/runtime and migration credentials separate.
- Deploy additive schema before code that requires the new columns; never deploy code first.
- Backfill in resumable, idempotent batches and verify row counts, one-owner membership and orphan reports.
- Keep the previous Worker compatible until the new code is confirmed healthy.
- Document rollback for each migration. Prefer forward repair for already-backfilled data; do not drop populated Business rows as an automatic rollback.
- Do not combine business identity migration with product deduplication, order creation or finance schema migration.

## 6. Data integrity checks

Before and after each stage, verify:
- every migrated BusinessProfile maps to exactly one Business;
- every legacy profile owner has exactly one ACTIVE OWNER membership;
- no shopper-only User receives a business accidentally;
- no business-owned record changes owner during backfill;
- all existing supplier catalogues and wholesale programmes remain discoverable to their intended parties;
- private prices and contact information remain hidden to outsiders;
- all partnership and conversation participants retain access;
- no orphaned business references or duplicate memberships exist;
- stock ledger totals still reconcile to existing product balances.

## 7. Required tests

- One person / one business legacy behaviour.
- One person / multiple businesses.
- Multiple members / one business.
- Revoked/suspended member denial.
- Buyer/supplier relationship does not create membership.
- Business capability off means all related writes are denied even to an otherwise authenticated member.
- Role presets cannot be self-assigned or mass-assigned.
- Cross-tenant object ID substitution returns non-disclosing denial.
- Background jobs require server-issued business context.
- Existing public browse and unauthenticated shopper flows remain unchanged.
- New schema and old Worker compatibility during the dual-read release.
- Database runtime role cannot bypass the application ownership boundary.

## 8. Exit criteria

The membership foundation is ready for wider adoption only when:
- baseline, migration and rollback have been reviewed;
- existing merchant access remains unchanged;
- all sensitive route groups have an actor/capability/business/object authorization matrix;
- cross-business tests pass;
- no legacy route still trusts a client-provided owner ID;
- the migration is repeatable and can resume after interruption;
- backup restoration has been demonstrated;
- desktop and mobile business navigation works for the owner.

**No production migration is approved by this plan alone.** It authorizes isolated implementation and test work, not live schema mutation.
