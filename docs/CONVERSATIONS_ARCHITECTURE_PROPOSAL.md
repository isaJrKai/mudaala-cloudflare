# Mudaala Conversations — Architecture and Access Model

**Status:** Version 1 is implemented on the isolated `feat/unified-conversations-production-v1` branch and reviewed in draft PR #422. It is not merged, migrated to production, or deployed. The Master Checklist release freeze remains binding.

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

## Version 1 model

Keep the model deliberately small and anchored to the existing business records:

- **Product enquiry:** remains on the existing `Enquiry` and `EnquiryMessage` records. No product message copying, dual writes, or second Telegram delivery/outbox system is introduced.
- **Wholesale thread:** one `WholesaleConversation` per `RetailerApplication`. Its one-to-one foreign key is the typed context; no unconstrained `contextType + contextId` pair is used.
- **Wholesale message:** `WholesaleConversationMessage` stores participant-authored text, sender, timestamp, and a per-sender UUID idempotency key. Body length is capped at 1,200 characters.
- **Participants:** are derived from the authoritative application relationship: the applying `retailerId` and the `wholesalerId` that owns the application programme. A separate participant table is deliberately unnecessary for this two-party v1.
- **Workflow timeline:** `RetailerApplicationEvent` remains authoritative. PUBLIC events are rendered as system timeline entries; INTERNAL events are never queried into the conversation.
- **Partnership context:** the accepted or suspended `WholesalePartnership` is resolved through its unique application relation. Commercial terms and permitted products remain in the existing partnership workflow, not duplicated into messages.

The migration adds these two wholesale tables, indexes, body constraints, RLS policies, and restricted runtime grants. Historical applications are backfilled idempotently. The backfill activity timestamp uses the newest PUBLIC event, then `submittedAt`/creation time; it never falls back to `updatedAt`, because an internal edit could otherwise change the customer-visible activity time.

Product enquiries keep their current Telegram guest hash, webhook replay protection, delivery leases, retries, and message IDs. Wholesale messages are durable Mudaala messages and do not silently route through Telegram or WhatsApp.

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

Re-check current account and relationship state on every request. Application withdrawal/decline and partnership suspension/end stop new wholesale messages immediately; the original parties retain read access to their historical thread. Referral attribution never grants message access. Preserve shopper phone privacy and never infer contact consent from participation. Notifications should not expose message bodies or private details on lock screens. Do not log message bodies, tokens, raw Telegram IDs, or private phone numbers.

Review the actual Postgres runtime-role/RLS model before designing policies. RLS is defence in depth; application-level per-user authorization remains mandatory.

## Service boundaries

Keep this as a small modular service, not microservices or a new event platform:
1. **Query:** an authorised combined inbox with 40-item keyset pagination, and wholesale thread history with 50-entry keyset pagination.
2. **Commands:** send wholesale text only after resolving the current retailer/owning-wholesaler relationship and application/partnership status.
3. **Delivery:** product enquiry Telegram delivery remains on its established durable outbox path. Wholesale messages are saved directly to Mudaala.
4. **Notifications:** transactionally deduplicated, private, and addressed only to the other authorised participant; lock-screen text contains no message body or private terms.
5. **Context resolver:** a concise safe summary derived from the authoritative application/partnership records.

Reuse the existing Enquiry delivery/outbox pattern where possible. Do not create a second competing retry system.

## Migration plan — additive and reversible

**A. Inventory and design**
- Find every Enquiry/EnquiryMessage reader and writer: API, UI, Telegram webhook, delivery retry, sales confirmation, notifications, and affiliate attribution.
- Map programme ownership/reviewer permissions and every PUBLIC/INTERNAL event surface.
- Reconcile the Master Checklist release freeze and database gates.

**B. Additive v1 foundation (implemented on PR #422; release approval still separate)**
- Add a unique one-to-one WholesaleConversation-to-RetailerApplication relation and message table.
- Derive the two parties from the retailer application and owning programme; do not create a generic participant directory.
- Keep product Enquiry and EnquiryMessage authoritative. No message copying, dual writes, or replacement of Telegram delivery.
- Add server-side role/status helpers, idempotent send, bounded pagination, and access tests.

**C. Wholesale backfill and parity (migration included; disposable CI proof required)**
- Create one wholesale conversation for every existing RetailerApplication, idempotently.
- Preserve the application and partnership as the source of truth; do not copy INTERNAL notes or private commercial terms into messages.
- Verify PUBLIC-only activity time, runtime-role access, indexes, checks, RLS policies, and grants in disposable PostgreSQL.
- Product enquiry rows and their message/delivery lifecycle remain untouched.

**D. Unified UI (implemented on the PR branch)**
- The existing Enquiries surface is labelled Conversations and combines product threads with wholesale application/partnership threads.
- Reuse the existing product message routes and keep the wholesale composer/context compact.
- The inbox and wholesale history are keyset-paginated; application decisions and agreed terms link back to Partnerships.
- Product follow-up consent, phone visibility, and Telegram delivery remain on their current routes.

**E. Contract later**
- Keep legacy tables/routes throughout a defined rollback window.
- Remove or repurpose legacy storage only in a separate reviewed migration after production parity and recovery evidence. No destructive cleanup in the initial rollout.

## Default experience

**Inbox:** counterpart, short context, latest activity preview, and status. v1 does not invent unread/read receipts or presence states; add them only after reliable per-participant read semantics are designed.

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

Before merge or release, reconcile P0 reliability/database gates, complete the remaining usage/access inventory, require green CI for the current branch, prove the migration and rollback in disposable PostgreSQL, confirm backup/recovery evidence, and name the staged rollout/rollback owner. PR #422 remains draft and no production migration or deployment has been performed.
