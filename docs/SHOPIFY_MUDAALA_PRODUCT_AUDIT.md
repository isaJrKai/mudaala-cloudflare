# Mudaala product coherence review — Shopify reference and wholesale journey

**Review date:** 2026-11-22  
**Repository baseline:** `main` at `7340226b7e74f52fe33fd4d0166be0831c9273b3`  
**Scope:** Evaluate existing Mudaala capabilities against Shopify's documented B2B patterns; inspect admin/settings and AI, NFC and Telegram integration; verify the existing wholesaler-to-retailer journey. This is an evaluation of what exists, not authorization to expand scope.

## Executive assessment

Mudaala already has a meaningful wholesale relationship workflow. It is not a checkout-first B2B storefront, and should not be reshaped into one merely to resemble Shopify. Its strongest existing differentiator is a relationship-first flow: public programme discovery without public wholesale prices, retailer application, wholesaler review, conditional product scope, explicit retailer acceptance of a saved terms snapshot, first-order requirements, and direct business-to-business payment/contact handoff.

The main coherence problems found in the repository are maintenance/documentation problems rather than a reason to add a new commerce subsystem:

1. An unused legacy wholesale UI component remains and calls an older set of API paths that are not present in the current route tree. The active app loads the newer `PartnershipsView`.
2. The Telegram merchant guide says product/photo publishing is excluded, while the webhook and assistant already support the validated `/post` flow.
3. The wholesale integration test verifies programme-term immutability but did not explicitly change the public listing price after acceptance. This review adds that regression assertion.

No production deployment or production-data changes are part of this review.

## Shopify reference: what is relevant

Shopify's official B2B documentation describes:

- Company profiles with one or more company locations; each location can have its own contacts, tax and shipping/billing details, pricing, payment terms and checkout settings.
- Location-level contact permissions such as ordering-only and location administrator.
- B2B catalogs that control product availability and prices for buyer groups or company locations.
- Quantity rules (minimum, maximum and increments) and volume price breaks.
- Company account requests and authenticated customer access to private B2B information.

Sources: [Companies and customers](https://help.shopify.com/en/manual/b2b/companies-and-customers), [B2B features by plan](https://help.shopify.com/en/manual/b2b/getting-started/plan-features), [Catalogs and pricing](https://help.shopify.com/en/manual/b2b/catalogs/index), [Quantity rules and volume pricing](https://help.shopify.com/en/manual/b2b/catalogs/quantity-pricing).

## Existing Mudaala wholesale implementation

The active UI is `src/components/commerce/partnerships-view.tsx`, loaded by `src/components/commerce/providers.tsx`. Retailer programme detail is handled by `src/components/commerce/retailer-programme-view.tsx`.

The current API and data model provide:

- A wholesaler-owned programme with active/draft/paused status, service area, opening/reorder minimums, product list, wholesale prices, minimum quantities and pack increments.
- Configurable retailer criteria with required/preferred/ongoing importance and application/before-first-order/ongoing timing.
- Public programme discovery and product identity without exposing wholesale prices.
- Authenticated retailer applications and owner-only application review.
- Information requests, under-review state, decline and conditional approval with a selected product allowlist.
- A partnership offer in `PENDING_ACCEPTANCE`; the retailer must explicitly accept the exact terms version.
- A saved terms snapshot containing approved products, public reference price, wholesale price, unit, minimum quantity, pack increment, order minimums, conditions, payment method and requirements.
- Required before-first-order answers gate release of the retailer's private order-ready product terms.
- Direct call/WhatsApp handoff and explicit copy that Mudaala does not collect wholesale payment or arrange delivery.

The integration test `scripts/test-wholesale-partnerships.ts` is run in the PR validation workflow. It covers public-price privacy, duplicate application prevention, wholesaler ownership, outsider isolation, conditional product access, acceptance, first-order gates and immutability when the wholesaler edits future programme terms.

### Shopify comparison and product decision

| Capability | Shopify B2B reference | Mudaala today | Review decision |
|---|---|---|---|
| Buyer business identity | Company and company locations | One Mudaala business profile/user per retailer relationship | Keep the simpler model until multi-branch buying is a demonstrated need. |
| Buyer staff permissions | Ordering-only and location admin | No company-staff permission layer in this wholesale flow | Do not add pre-emptively; preserve current account ownership checks. |
| Private product/pricing access | Catalogs assigned to markets/companies/locations | Public programme discovery hides wholesale prices; approved offer is private to the retailer | Preserve; it fits Mudaala's network/discovery model. |
| Quantity constraints | Minimum, maximum, increment | Minimum quantity and pack increment, plus opening/reorder order minimums | Existing coverage is useful; maximum quantity is not currently represented. |
| Volume pricing | Quantity price breaks | One agreed wholesale price per product in a programme snapshot | A future candidate only if wholesalers need tiered pricing; not required to validate the current flow. |
| Payment and checkout | Payment terms, draft orders, checkout and payment workflows | Prepaid terms; payment arranged directly between businesses | Preserve the explicit handoff. Do not imply Mudaala has processed an order or payment. |

Mudaala should borrow Shopify's clarity around buyer-specific access, understandable quantity rules and clear account ownership—not copy its checkout, tax, credit or fulfilment assumptions. Those would change Mudaala's product model.

## Admin and settings coherence

The platform admin surface at `/admin` includes aggregate analytics, people/shops/listings directory, moderation reports, administrative audit history, restriction appeals and feedback/support. The analytics API returns aggregates and intentionally excludes account identifiers, names, phone numbers and raw event histories. Admin routes and the server-rendered page repeat server-side authorization checks.

User settings are grouped into Account & security, Google seller identity, Shop profile, Telegram account, Notifications, Language and Privacy & your data. Saved-search alerts and notifications link to their dedicated workspaces. Advanced PostgreSQL deployment settings are separate and admin-gated; credentials are masked in responses and stored encrypted server-side.

This is a coherent separation between ordinary account preferences and platform-operator controls. No new settings hub is recommended by this review.

## AI, Telegram and NFC coherence

### AI

The current conversational assistant is in the Telegram channel and uses Groq with `openai/gpt-oss-120b`. It receives limited read-only shop context, has bounded conversation history and usage limits, and is instructed not to claim live catalogue searches or perform arbitrary writes. Deterministic backend commands perform privileged operations. This is a support/assistance layer, not yet a general autonomous agent across every Mudaala surface.

### Telegram

Telegram reuses the same Mudaala user, shop, listing and enquiry records. Account linking is explicit; shopper identity is not silently converted into merchant privileges. Seller enquiries require a shop profile, a linked Telegram account and explicit opt-in. The webhook includes deterministic product publishing through `/post`, plus commands for products, collections, enquiries, public shop link, search and feedback. Product publishing uses the existing listing publisher and photo-import/moderation path.

The first merchant guide was stale and contradicted this implementation. This review updates it to describe the actual supported `/post` flow while keeping richer catalogue edits and shop-profile management in the main workspace.

### Cross-channel boundary for wholesale

The wholesale application/approval workflow is currently a web workspace capability. The Telegram assistant can guide users and run its supported deterministic shop/product/enquiry commands, but it does not manage wholesale programmes, retailer applications or partnership approvals, and its natural-language layer cannot query live catalogue data. NFC/QR tags open the public shop identity and must not expose private retailer terms or wholesale prices. This is a clear current boundary, not evidence that wholesale state is duplicated across channels. Any future Telegram wholesale actions should call the same authenticated wholesale APIs and preserve the same ownership, privacy and acceptance checks.

### NFC / QR

The tap-to-shop tag model stores only a Mudaala shop URL, never payment details. Sellers can create/manage tags, rename, disable, rotate and mark them locked; the UI supports QR printing and Web NFC writing where available. Tag taps and QR scans are aggregate counters, not buyer identity tracking. The shop page adds buyer safety checks and a report path for potentially swapped tags.

These channels are connected to the existing shop identity rather than maintaining parallel merchant or catalogue databases.

## Findings and actions in this review

- **Removed:** unused legacy `wholesale-partnerships-view.tsx`. It was not loaded by the active provider and referenced old `/api/wholesale/*` endpoints absent from the current route tree. The active workflow remains `PartnershipsView` and `RetailerProgrammeView`.
- **Updated:** `docs/TELEGRAM_MERCHANT_ASSISTANT.md` so its command list and product/photo publishing description match the webhook and assistant.
- **Strengthened:** `scripts/test-wholesale-partnerships.ts` to reprice the public listing after the retailer has accepted the offer and assert the agreed listed-price reference remains unchanged. The test also verifies the public listing price itself changed.
- **No new product feature:** multi-location companies, staff roles, volume pricing, checkout, payment processing, credit terms and delivery management remain out of scope pending evidence of actual demand and an explicit product decision.

## Remaining verification

The repository contains an API integration test for the wholesale flow, but code inspection and CI are not the same as a real merchant browser acceptance test. The following still needs a controlled browser session using one disposable wholesaler, one disposable retailer and one unrelated account:

1. Publish a programme and verify it appears in public discovery without wholesale prices.
2. Apply as the retailer; verify the wholesaler sees the application and an unrelated account cannot.
3. Request information, resubmit, and verify the correct status and public event history.
4. Conditionally approve selected products; verify the retailer sees the exact offer but no active access before acceptance.
5. Accept the stated terms; verify the accepted timestamp and selected product scope.
6. Verify required first-order standards block order-ready access until submitted.
7. Reprice the public listing and edit future programme terms; verify the retailer's accepted snapshot does not silently change.
8. Verify internal reviewer notes and private pricing never appear to unrelated users.
9. Verify payment and delivery remain explicit direct-business handoffs, not completed Mudaala transactions.

Do not use real customer accounts or production data for destructive test flows. Record browser evidence separately from CI results.
