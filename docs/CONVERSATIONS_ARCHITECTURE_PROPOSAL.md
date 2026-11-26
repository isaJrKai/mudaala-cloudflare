# Mudaala Conversations — Architecture Proposal

**Status:** Design proposal only. No schema, API, UI, migration, or production change is authorised by this document.

## Product principle

One simple Conversations experience for real commerce discussions. Sophistication stays inside the design and engineering; people should not need to understand channels, context types, delivery machinery, or permissions.

The experience should feel calm, obvious, fast, and mobile-first:
- One inbox and one familiar thread view.
- The product, shop, application, or partnership context remains attached.
- One clear reply action; progressive disclosure for everything else.
- Mudaala Enquiries is the primary path. Telegram/WhatsApp are optional channels or handoffs, not separate conversation identities.
- No cluttered dashboards, redundant cards, channel-specific inboxes, or unnecessary controls.
- No fake online, typing, read, or delivery states.

This is a commerce communication layer, not a social network or WhatsApp clone.

## Existing foundations to preserve

### Product Enquiries
`Enquiry` is the business lead record: listing, merchant, optional signed-in shopper, optional protected Telegram guest hash, status, contact channel, follow-up consent, variant snapshot, affiliate attribution, timestamps, and links to sales/conversions.

`EnquiryMessage` stores messages and the current Telegram delivery lifecycle: status, attempts, retry time, lease, delivered time, last error, and Telegram update deduplication ID. The existing web API checks merchant/shopper participation. The current inbox and message UI should be adapted, not discarded.

### Wholesale
`RetailerApplication` and `WholesalePartnership` remain authoritative for application status, decisions, terms, product permissions, and commercial relationship state. `RetailerApplicationEvent` remains an audit/workflow timeline with PUBLIC and INTERNAL visibility; it is not a chat transcript. Internal notes must never leak into customer messages.

### Telegram identity
Guest Telegram identities are represented by a protected hash. Raw Telegram IDs must never become public participant identifiers. Telegram remains a transport adapter. Preserve existing deduplication, leases, retries, and delivery semantics.

## Target model (conceptual, not a migration)

Keep the model deliberately small:
- **Conversation:** stable thread identity, lifecycle, timestamps, and context.
- **Participant:** authorised user or protected external guest identity, role, and participation state.
- **Message:** durable authored content, sender, timestamp, and idempotency key.
- **Delivery:** optional channel-specific attempt/status/retry metadata, separate from message persistence.
- **Typed context:** a referentially safe link to exactly one originating domain record.

Avoid an unconstrained `contextType + contextId` pair. Prefer a context table with typed foreign keys and a database CHECK constraint, or explicit typed relations. Prove the chosen Prisma/Postgres representation in disposable PostgreSQL before proposing production migration.

Initial contexts:
1. Product enquiry — linked one-to-one to existing `Enquiry`.
2. Wholesale application — linked to `RetailerApplication`.
3. Wholesale partnership — linked to `WholesalePartnership`.
4. General shop conversations — defer until there is a demonstrated need and precise access rules.

Do not copy listing or seller fields into a second source of truth when they can be derived from the Enquiry.

## Access rules

Every inbox, thread, message, attachment, notification, and delivery operation must enforce access on the server. UI filtering is not security.

| Actor | Product enquiry | Application | Partnership |
|---|---|---|---|
| Shopper / retailer | Their own enquiry | Their own application | Their own partnership |
| Merchant / supplier | Merchant on that enquiry | Owning programme's authorised owner/reviewer | Supplier side of that partnership |
| Internal reviewer | No access by default | Explicitly authorised; internal notes remain separate | No access by default |
| Affiliate / MVP | No access from referral attribution | No access | No access unless independently authorised |
| Telegram guest | Only the enquiry proven by protected identity | Not in initial scope | Not in initial scope |
| Other user | No access | No access | No access |

Re-check current account and relationship state on every request. Revocation, suspension, withdrawal, or partnership end must take effect immediately. Referral attribution never grants message access. Preserve shopper phone privacy and never infer contact consent from participation. Notifications should not expose message bodies or private details on lock screens. Do not log message bodies, tokens, raw Telegram IDs, or private phone numbers.

Review the actual Postgres runtime-role/RLS model before designing policies. RLS is defence in depth; application-level per-user authorization remains mandatory.

## Service boundaries

Keep this as a small modular service, not microservices or a new event platform:
1. **Query:** authorised inbox summaries and paginated history.
2. **Commands:** create/reuse, send, mark read, archive, resolve; validate role and state.
3. **Delivery:** web inbox is durable; Telegram is optional transport. A provider failure never loses the saved message.
4. **Notifications:** deduplicated, private, and addressed only to the other authorised participant.
5. **Context resolver:** concise safe summary from the authoritative domain record.

Reuse the existing Enquiry delivery/outbox pattern where possible. Do not create a second competing retry system.

## Migration plan — additive and reversible

**A. Inventory and design**
- Find every Enquiry/EnquiryMessage reader and writer: API, UI, Telegram webhook, delivery retry, sales confirmation, notifications, and affiliate attribution.
- Map programme ownership/reviewer permissions and every PUBLIC/INTERNAL event surface.
- Reconcile the Master Checklist release freeze and database gates.

**B. Additive foundation (requires separate approval)**
- Add minimal conversation/context/participant structures.
- Add a unique one-to-one Enquiry-to-Conversation mapping.
- Keep Enquiry and EnquiryMessage authoritative initially. No message copying or dual writes until the compatibility design is tested.
- Add authorization helpers and tests before new routes.

**C. Backfill and parity**
- Create one Conversation per eligible Enquiry and exact participants.
- Preserve message IDs, order, sender, timestamps, Telegram update IDs, guest linkage, and delivery metadata.
- Compare counts, ordered IDs, and delivery-state totals.
- Shadow-read and compare against current enquiry APIs without exposing shadow data to users.
- If dual-write is later needed, make it transactional and idempotent; never permit split-brain message storage.

**D. Gradual UI rollout**
- Behind a server-side feature flag, render existing enquiries through the shared inbox/thread UI.
- Keep current routes as compatibility adapters.
- Add wholesale contexts only after role boundaries are tested.
- Keep Telegram as an adapter and retain durable retry/lease behavior.

**E. Contract later**
- Keep legacy tables/routes throughout a defined rollback window.
- Remove or repurpose legacy storage only in a separate reviewed migration after production parity and recovery evidence. No destructive cleanup in the initial rollout.

## Default experience

**Inbox:** counterpart, short context, latest message preview, unread state. Start with All and Unread only if those filters are needed. Search can wait until volume justifies it.

**Thread:** clear identity, small context strip linking to the originating record, chronological messages, clear sender distinction, timestamps, one composer, one send action. Delivery internals stay hidden unless a user needs to know an action failed.

Application decisions, terms, and reviewer events remain in their existing workflow surfaces; the conversation links to them instead of duplicating them.

## Explicitly out of scope initially

Group chat, public comments, typing indicators, online presence, pervasive read receipts, voice/video calls, reactions, AI auto-replies, autonomous negotiation, arbitrary file sharing, and channel-switching UI. Add capabilities only when observed customer behavior proves the need.

## Reliability and tests

- Bounded pagination and deterministic ordering (timestamp plus ID).
- Index inbox queries by participant and last activity; verify query plans and Worker CPU.
- Idempotent sends and Telegram webhook replay; bounded delivery retries and leases.
- Measure message-save success separately from provider-delivery success.
- Test cross-user/shop denial for every operation; shopper/merchant privacy; guest isolation; affiliate non-access; wholesale owner/retailer/reviewer boundaries; INTERNAL event separation; revocation; retry and dedupe; backfill parity; 320px mobile layouts and keyboard states.
- Run the full existing API/browser suite against the established baseline.

## Release gates and current decision

The Master Checklist execution freeze remains in force. Open operational/reliability and database-privilege follow-ups must be reconciled before schema migration or feature release. A successful product deployment does not automatically close those gates.

Before implementation, require explicit approval of the implementation slice, disposition of P0 reliability/database gates, complete usage inventory and access-matrix review, disposable Postgres migration/rollback proof, applicable backup/recovery evidence, and a staged rollout/rollback owner.

**Decision requested:** approve this as the design direction only. This proposal makes no production database changes, migrations, API/UI changes, message copying, dual writes, or deployments.
