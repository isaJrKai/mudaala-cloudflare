# Telegram Serverless — Mudaala Merchant Operating Environment Assessment

**Status:** Research decision record; no production migration approved  
**Date:** 2026-12-03  
**Repository:** isaJrKai/mudaala-cloudflare  
**Branch:** research/telegram-serverless-merchant-environment

## Executive decision

Proceed with a bounded proof of concept for Telegram Serverless as Mudaala's Telegram execution layer and a candidate host for a future Telegram-native merchant workspace.

Do not move the production @MudaalaMerchantbot webhook or the existing Merchant Mini App yet.

The architectural boundary remains:

- **Telegram Serverless:** Telegram update handlers, Bot API interaction, Telegram-specific conversation/menu state, and (only after a separate compatibility test) an optional Telegram-hosted Mini App and its endpoints.
- **Cloudflare Workers / Mudaala API:** business rules, identity and permissions, catalogue operations, enquiry creation and message routing, notifications, abuse controls, media ingestion/moderation, and scheduled jobs.
- **Supabase PostgreSQL:** authoritative Mudaala user, shop, listing, enquiry, message, notification, saved-product, and analytics data.
- **Supabase Storage:** authoritative product-image storage, retaining the existing quarantine/moderation/promotion pipeline.
- **Mudaala web application:** canonical public marketplace and account/workspace outside Telegram.

Telegram's SQLite database is not a second Mudaala commerce database. It may be used for temporary Telegram interaction state, short-lived menus/wizards, or Telegram-specific cache only where that is measurably useful.

## Why the opportunity is real

The current official Telegram Serverless documentation describes more than webhook hosting:

- Bot update handlers run on Telegram infrastructure and can call the Bot API through the built-in SDK.
- Every bot gets a persistent SQLite-backed database.
- Mini App static files can be hosted at an app-specific tgcloud.ai address.
- Mini App endpoints receive platform-verified Telegram init data.
- The CLI supports atomic code pushes, explicit schema migrations, handler/endpoint test runs, and webhook status/synchronisation.
- BotFather exposes handlers, endpoints, the project library, database and Mini App files for editing/testing.

These capabilities make it worth evaluating as a Telegram-specific operating environment, rather than a simple relocation of the webhook.

Official documentation: https://core.telegram.org/bots/serverless/

## Repository baseline verified

The current main branch already contains a substantial Telegram integration:

- The Telegram webhook route is a 1,857-line Node.js webhook. It handles messages, callback queries and inline queries and imports Mudaala's Prisma, rate-limit, listing, media, moderation, enquiry, and assistant services.
- The webhook authenticates Telegram's webhook secret header, bounds incoming payloads, deduplicates normal updates in PostgreSQL, rate-limits chats, and releases its deduplication reservation when processing fails so Telegram can retry.
- The enquiry delivery module implements a PostgreSQL-backed delivery outbox with leases, bounded attempts, retry timing and explicit delivery states.
- Product photo ingestion is already routed through Mudaala's existing storage quarantine, image moderation and promotion pipeline.
- Account linking, opt-in, Mini App session creation and Telegram identity verification already exist under the Telegram API routes.
- The current Merchant Mini App is a 573-line client component with Home, Products, Insights and My Shop areas. It uses the Telegram WebApp bridge, the existing Mudaala session cookie and same-origin Mudaala APIs. Some deeper actions navigate to existing Mudaala pages.
- The Telegram merchant-assistant, Mini App and commerce-assistant documents describe the existing product boundaries and shipped workflows.
- There is no tgcloud project in the current repository tree and @tgcloud/cli is not a dependency in the current package.json.

Relevant implementation:
- https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/app/api/telegram/webhook/route.ts
- https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/enquiry-delivery.ts
- https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/lib/telegram-product-photo.ts
- https://github.com/isaJrKai/mudaala-cloudflare/blob/main/src/components/telegram/merchant-mini-app.tsx
- https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/TELEGRAM_MINI_APP.md

## Compatibility findings

### What can move cleanly

The current webhook's Telegram-facing transport layer is a good candidate for a Serverless implementation:

- Message, callback_query and inline_query handlers can become separate tgcloud handler modules.
- Telegram Bot API calls can use the Serverless SDK instead of the current hand-written HTTP wrappers.
- Menu navigation and Telegram-specific conversational presentation can live in shared Serverless modules.
- Telegram update IDs remain available through the handler context (ctx.update), so the migration can preserve update-level idempotency.
- Serverless provides a test-run command before deploying modules.

### What cannot be transplanted

The present webhook is explicitly a Node.js route. It imports Node crypto, Buffer, Prisma, Mudaala aliases, Cloudflare bindings and application-specific helpers. Telegram's documented runtime accepts only its SDK and project-local modules: it has no npm packages or filesystem, and outbound networking uses the SDK fetch.

Therefore, do not copy the 1,857-line route into tgcloud. Split the Telegram transport from business services and call Mudaala through an authenticated API bridge.

### Why SQLite must not become the commerce database

Telegram Serverless provides one SQLite database per bot, but its runtime has foreign-key enforcement disabled and the schema DSL rejects foreign-key declarations. Mudaala already has relational ownership, account linking, product, enquiry and message records in PostgreSQL. Duplicating these records would introduce synchronisation, stale state and tenant-isolation risks.

Use Telegram SQLite only for non-authoritative Telegram state. Keep every business write and permission check in Mudaala's existing PostgreSQL-backed services.

### Critical unresolved gate: secure Serverless-to-Mudaala authentication

The official documentation shows that Serverless handlers can make outbound HTTP calls and that Mini App endpoints receive verified Telegram init data. However, the published runtime documentation does not clearly specify a runtime secret/environment-variable injection contract for a message or callback handler to authenticate itself to an external Mudaala API. The documented TGCLOUD_TOKEN is the CLI deployment credential, not evidence of an application runtime secret store.

This is a proof-of-concept gate, not a reason to assume the feature is unavailable. Verify in BotFather/CLI whether a server-side secret can be securely configured, accessed at runtime, rotated and kept out of deployed source, logs and the SQLite database. Do not hard-code a shared key, reuse the CLI token as an application secret, or store a service credential in a public module.

If runtime secret storage is not available, stop and design another reviewed trust mechanism before any migration. A Cloudflare API must not accept arbitrary Telegram IDs or unverified update payloads from the public internet.

### Mini App hosting is promising, but not a drop-in move

Telegram can host a static Mini App and expose endpoints that receive platform-verified init data. However:

- The current component is part of a Next.js application and relies on same-origin relative APIs and an HttpOnly Mudaala session cookie.
- Telegram's hosted Mini App is served from a separate tgcloud.ai origin.
- The Serverless endpoints are designed to be called from that bot's Mini App and receive verified Telegram init data.
- The current Next.js app is not automatically configured for Telegram's static host; the documentation says Next.js needs a static export configured manually.

Therefore, keep the existing Mini App at https://mudaala.store/telegram for the first bot-runtime trial. Evaluate a dedicated Vite/React merchant surface on Telegram hosting only after the API-auth bridge is proven and after testing CORS, session/token handling, deep links, Android WebView behaviour and the user experience. The static-hosted app must still use Mudaala as its sole commerce source of truth.

## Target architecture

Telegram users
  |
  v
Telegram Serverless
  - message, callback_query and inline_query handlers
  - Telegram menu and wizard state
  - Telegram Bot API SDK
  |
  | authenticated, scoped server-to-server requests
  v
Mudaala integration API on Cloudflare Workers
  - verify service identity, timestamp and replay protection
  - resolve Telegram identity to Mudaala account
  - enforce shop ownership and permissions
  - invoke existing domain/application services
  |
  +------ Supabase PostgreSQL (authoritative records)
  +------ Supabase Storage + existing photo moderation
  +------ Existing enquiry outbox / notification and retry system

Mudaala website and current /telegram workspace continue using existing Cloudflare APIs and sessions.

The bridge must accept domain operations, not arbitrary database commands. Examples include search_active_listings, get_merchant_summary, create_listing_from_telegram_photo, list_merchant_enquiries, and reply_to_enquiry. Every request must be scoped to the verified Telegram identity and then mapped to Mudaala's own account and shop permissions. A natural-language model may help classify intent, but it must never authorize a request or issue arbitrary writes.

A separate service credential/HMAC scheme is preferable to reusing user sessions or the scheduled-sweep secret. The precise scheme depends on the runtime secret capability verified in the POC. Require timestamp freshness, request-body signing, replay protection/idempotency and narrow operation scopes.

## Recommended proof of concept

Use a separate staging/test bot first. Do not enable Serverless, deploy code, or change the webhook for @MudaalaMerchantbot during the POC.

### Slice A — runtime and trust proof

1. Enable Serverless for a disposable test bot in BotFather and obtain its separate CLI access token locally.
2. Scaffold a dedicated project under a research folder; keep the tgcloud deployment folder separate from the main Next.js build.
3. Deploy/test a harmless message handler and callback handler using the CLI's test-run facility.
4. Verify runtime secret storage and rotation. Confirm a handler can make an authenticated request to a non-production Mudaala API endpoint without exposing the secret.
5. Confirm duplicate update behaviour, retries, Bot API 429 handling and observability.

### Slice B — one real vertical workflow

Build one end-to-end test workflow against a non-production Mudaala environment:

1. Link a test Telegram identity to a test Mudaala merchant using the existing one-time linking mechanism.
2. Display the linked merchant's shop summary through the authenticated bridge.
3. List the merchant's own active products.
4. Trigger one product-photo workflow using a Telegram file_id, while Cloudflare still performs the existing file retrieval, quarantine, moderation and publish operation.
5. Create or open one test enquiry and send a merchant reply through the existing PostgreSQL outbox.
6. Prove one test merchant cannot read or mutate another merchant's records.

This slice is deliberately small but crosses identity, data access, media, business rules, notifications and delivery. If this works safely, the architecture is viable.

### Slice C — merchant operating environment evaluation

Only after Slice A and B pass, prototype a Telegram-hosted merchant Mini App for common seller tasks:

- Today/home: new enquiries, products needing attention and clearly labelled shop activity.
- Products: publish, edit, availability and archive using Mudaala's existing rules.
- Enquiries: open the correct thread, reply, and see delivery status.
- Shop: profile essentials, public shop link, MU-CODE and QR.
- Insights: actual recorded product views, contact taps and seller-recorded sales with their correct meanings.
- Notifications: actionable links/buttons back to the exact product or enquiry.

The bot should remain the fast command/notification layer; the Mini App should be the structured workspace. Do not force customers to create Telegram or Mudaala accounts to browse the public marketplace.

## Acceptance criteria

The POC passes only when all of the following are demonstrated:

- No service secrets are committed, embedded in deployed JavaScript, written to SQLite, returned to the client or logged.
- Cloudflare rejects unsigned, stale, replayed and incorrectly scoped requests.
- Telegram identity is linked to the correct Mudaala account, and all merchant actions verify ownership in the Mudaala backend.
- Repeated Telegram updates cannot create duplicate products, enquiries or replies.
- A lost/retried webhook update does not lose a persisted enquiry message or produce duplicate customer-visible delivery.
- Product photos use Mudaala's current quarantine, moderation and promotion path.
- The Telegram SQLite database contains no authoritative shop, product, enquiry, message, payment or notification records.
- The user experience remains reliable on a low-cost Android device and a slow mobile connection.
- Latency, error/retry rates, operator effort, resource limits and actual costs are measured against the current Cloudflare webhook.
- A documented rollback restores the webhook to the current Cloudflare endpoint without dropping pending updates.

## Production cutover controls

Telegram's webhook is platform-managed by Serverless and can be synchronised to its handler set. Mudaala currently has a GitHub Actions workflow and script that register the production webhook at https://mudaala.store/api/telegram/webhook. Those two mechanisms must not compete.

Before any production cutover:

1. Complete the POC and a reviewed production PR.
2. Prepare a runbook to inspect current webhook state and pending updates.
3. Retire/disable the old registration workflow's ability to reset the production webhook to Cloudflare once Serverless owns it.
4. Confirm deployed handlers cover the exact required update types.
5. Synchronise the Serverless webhook without dropping pending updates.
6. Verify bot messages, inline search, callback actions, merchant linking, photo publishing, enquiry relay and delivery retry end to end.
7. Keep the Cloudflare webhook implementation and its registration rollback path available until the new runtime is stable.
8. For rollback, re-register the Cloudflare endpoint and verify delivery before considering the cutover reversed.

No production webhook or BotFather configuration has been changed as part of this assessment.

## Open questions to close during the POC

- What is the supported BotFather runtime-secret mechanism for handlers/endpoints, how are values rotated, and are there separate secrets for staging and production?
- What are the actual per-bot database size, execution time/CPU/memory, outbound HTTP and concurrency limits?
- What are the current pricing, support, availability/SLA and data backup/export/restore guarantees?
- Can a tgcloud.ai Mini App be kept usable with Mudaala's canonical APIs without relying on third-party cookies?
- How are runtime logs retained, queried and exported for production incident investigation?
- What is the measured latency and failure/retry behaviour from Uganda mobile networks?

The public documentation reviewed for this assessment describes the runtime, SQLite constraints, handler testing, webhook management, Mini App hosting and endpoints, but does not publish a complete resource/pricing/SLA/backup specification. These should be confirmed rather than guessed.

## Final recommendation

Proceed with the test-bot proof of concept. The opportunity is substantial enough to justify investment, especially for Telegram-native merchant workflows and a richer in-Telegram workspace. The right outcome is not to move Mudaala's application off Cloudflare. It is to let Telegram own the Telegram interaction runtime while Mudaala continues to own commerce, identity, media and data.

**Current decision: GO for isolated POC; NO-GO for production webhook or Mini App cutover until the secure bridge and operational guarantees pass.**
