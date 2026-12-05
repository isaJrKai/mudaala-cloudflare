# Telegram merchant intelligence foundation

**Status:** Implemented foundation only; no new model provider or autonomous publishing is enabled.
**Channel:** `@MudaalaMerchantbot`
**Scope:** Provider-neutral contracts, bounded persistent Telegram intake sessions and merchant-intake evidence handling.

## Purpose

Allow Telegram to become a durable input channel for a future multimodal merchant-onboarding workflow without binding Mudaala to a model vendor or creating a parallel commerce database.

The merchant may eventually send business details, locations, product descriptions, photographs, documents and voice notes in any order. The system must preserve the source of each extracted fact and distinguish a merchant claim from verified platform truth.

## Implemented seams

- `src/lib/intelligence/contracts.ts`: versioned task, channel, evidence, draft, conflict, usage and receipt contracts.
- `src/lib/intelligence/gateway.ts`: injected provider interface with explicit task allowlisting, payload/output byte limits, token cap, timeout, output parser and safe provider failure.
- `src/lib/intelligence/merchant-intake.ts`: owner-bound intake draft, mixed-source fact merge, duplicate evidence handling, conflict detection and explicit owner-review transition.
- `src/lib/intelligence/telegram-intake-message.ts`: deterministic Telegram message adapter that normalizes text, photo captions, document/voice references and location pins without corrupting file IDs.
- `src/lib/intelligence/telegram-intake-session.ts`: bounded session and evidence contracts for text, captions, photo references, documents, voice notes and location pins; 30-item and 16 KB limits; rolling 24-hour expiry; collision-safe idempotent evidence and explicit submission.
- `src/lib/intelligence/telegram-intake-crypto.ts`: AES-256-GCM authenticated encryption for temporary intake payloads, with a separate domain-derived key from the existing settings encryption secret.
- `src/lib/intelligence/telegram-intake-store.ts`: AppSetting-backed persistence with encrypted payloads, domain-separated HMAC identity keys, owner binding, compare-and-swap updates, expiry, retry safety, explicit cancellation and bounded expiry cleanup.
- Telegram webhook commands: `/intake`, `/intake-status`, `/intake-finish` and `/intake-cancel`; an active intake captures non-command messages and supported media in any order.
- Unit tests cover provider-off behaviour, bounded input/output, invalid model output, provider failure, mixed-source facts, conflicting prices, Telegram message normalization, media reference integrity, authenticated encryption/tamper rejection, duplicate webhook deliveries, byte/item limits, expiry and submission.

## Security and authority boundaries

1. Telegram identity must be linked through the existing one-time `/link CODE` flow. The server resolves the Mudaala owner; a Telegram message never supplies an owner ID.
2. Facts extracted from text, images, documents, voice or model output are untrusted claims with provenance. They do not establish identity, ownership, stock, price truth, verification or consent.
3. The model gateway has no database, storage, network-tool, shell or domain-service access. It only returns a bounded candidate value for a caller-supplied parser to validate.
4. A proposed action is inert. Listing creation, media storage, moderation, profile changes and publication must continue through existing Mudaala domain services.
5. Conflicting values remain visible for owner review. Model confidence never silently chooses a price or changes an existing merchant record.
6. A task must be explicitly enabled by policy and a provider must be injected. With no provider or a disabled task, the deterministic bot continues to work.
7. Intake sessions use the existing `AppSetting` store; payloads are AES-256-GCM encrypted before persistence and Telegram identifiers used for lookup are protected with a separate domain-separated HMAC derived from the existing settings encryption key. Expired records are physically purged by the existing daily CRON_SECRET-protected sweep in bounded batches. No new table, migration, production secret or external runtime is introduced.

## Deliberately not included

- No claim of multimodal understanding or automatic shop creation.
- No model selected or configured; provider choice requires a separate privacy, latency, cost and quality review.
- No direct AI write access, autonomous publishing or broad account creation.
- The Telegram intake stage stores temporary Telegram file references and merchant-submitted text/coordinates; it does not download, transcribe, OCR, classify or match those materials yet.
- Intake requires an already-linked Mudaala account. Account creation and identity verification remain in the existing secure web registration flow; the bot never creates an account from an unverified Telegram message.
- `/intake-finish` marks the material submitted for a future review stage only. It does not create shop records, change profile fields, create listings or publish products.
- Session data expires 24 hours after the last accepted item, is deleted on explicit cancellation or Telegram unlink, and is bounded to 30 items / 16 KB.
- No production migration or deployment.

## Next integration sequence

1. Add file download and ingestion adapters that validate Telegram media MIME, size and bytes before OCR, transcription or image understanding.
2. Add extraction providers behind the gateway, initially disabled, with a consented evaluation set covering local product language, currencies, units and Ugandan place names.
3. Convert provider output into versioned facts with evidence references; keep conflicts and low-confidence fields visible rather than guessing.
4. Render a concise review summary in Telegram; require owner confirmation before calling existing listing/profile services.
5. Verify webhook replay, cross-tenant access, media moderation, provider outage and partial-import recovery before enabling any model task.
