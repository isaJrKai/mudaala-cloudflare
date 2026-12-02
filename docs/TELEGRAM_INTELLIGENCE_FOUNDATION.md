# Telegram merchant intelligence foundation

**Status:** Implemented foundation only; no new model provider or autonomous publishing is enabled.
**Channel:** `@MudaalaMerchantbot`
**Scope:** Provider-neutral contracts and merchant-intake evidence handling.

## Purpose

Allow Telegram to become a durable input channel for a future multimodal merchant-onboarding workflow without binding Mudaala to a model vendor or creating a parallel commerce database.

The merchant may eventually send business details, locations, product descriptions, photographs, documents and voice notes in any order. The system must preserve the source of each extracted fact and distinguish a merchant claim from verified platform truth.

## Implemented seams

- `src/lib/intelligence/contracts.ts`: versioned task, channel, evidence, draft, conflict, usage and receipt contracts.
- `src/lib/intelligence/gateway.ts`: injected provider interface with explicit task allowlisting, payload/output byte limits, token cap, timeout, output parser and safe provider failure.
- `src/lib/intelligence/merchant-intake.ts`: owner-bound intake draft, mixed-source fact merge, duplicate evidence handling, conflict detection and explicit owner-review transition.
- Unit tests cover provider-off behaviour, bounded input/output, invalid model output, provider failure, mixed source facts, conflicting prices and malformed evidence.

## Security and authority boundaries

1. Telegram identity must be linked through the existing one-time `/link CODE` flow. The server resolves the Mudaala owner; a Telegram message never supplies an owner ID.
2. Facts extracted from text, images, documents, voice or model output are untrusted claims with provenance. They do not establish identity, ownership, stock, price truth, verification or consent.
3. The model gateway has no database, storage, network-tool, shell or domain-service access. It only returns a bounded candidate value for a caller-supplied parser to validate.
4. A proposed action is inert. Listing creation, media storage, moderation, profile changes and publication must continue through existing Mudaala domain services.
5. Conflicting values remain visible for owner review. Model confidence never silently chooses a price or changes an existing merchant record.
6. A task must be explicitly enabled by policy and a provider must be injected. With no provider or a disabled task, the deterministic bot continues to work.
7. No provider key, new database table, migration, production secret, external runtime or feature flag is introduced by this foundation.

## Deliberately not included

- No claim of multimodal understanding or automatic shop creation.
- No model selected or configured; provider choice requires a separate privacy, latency, cost and quality review.
- No direct AI write access, autonomous publishing or broad account creation.
- No persistent Telegram intake-session integration yet. The contracts are designed to be connected to a bounded, tenant-scoped session store in a later step.
- No production migration or deployment.

## Next integration sequence

1. Add a bounded Telegram intake-session repository with expiry, ownership binding, idempotency and deletion.
2. Connect Telegram text, captions, photo file references, voice and location updates to one normalized evidence envelope.
3. Add extraction providers behind the gateway, initially disabled, with a consented evaluation set covering local product language, currencies, units and Ugandan place names.
4. Render a concise review summary in Telegram; require owner confirmation before calling existing listing/profile services.
5. Verify webhook replay, cross-tenant access, media moderation, provider outage and partial-import recovery before enabling any model task.
