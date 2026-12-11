# 01 — Mudaala System Inventory

**Baseline:** `main` at `5e16b9636cc1164196b548a1ec57c91a2da62831` (11 Dec 2026).

## Scale of the current system

A recursive repository inventory found approximately:

- 67 Prisma data models.
- 156 API route files.
- 130 TypeScript domain/library files under `src/lib`.
- 60 PostgreSQL migration files.
- 47 files matched as tests/specifications by the repository filename scan.
- 11 GitHub Actions workflows.

These counts describe repository structure, not feature completeness or runtime reliability.

## Architecture

- Application: Next.js App Router, TypeScript and React.
- Runtime/deployment: Cloudflare Workers using OpenNext.
- Database: PostgreSQL on Supabase, accessed with Prisma through Cloudflare Hyperdrive.
- Media: Supabase Storage and a Cloudflare Stream integration.
- Delivery and operations: GitHub Actions, Worker health checks, scheduled routes, Cloudflare Durable Objects for shared rate limiting.

The README defines Mudaala as a discovery/contact marketplace. Buyers discover products and contact merchants directly. Mudaala does not currently operate general in-app checkout, escrow or delivery dispatch.

## System map

| System | Existing responsibilities | Important records / code |
|---|---|---|
| Identity and access | Accounts, sessions, authentication, account restrictions and linked identities | `User`, `Session`, `GoogleIdentity`, `src/lib/auth.ts` |
| Merchant identity | Shop profile, public contact, location, shop code and moderation state | `BusinessProfile` |
| Public catalogue | Offers/requests, product facts, categories, variants, photos and expiry | `Listing`, `ListingVariant`, `src/lib/listing-publisher.ts` |
| Operational product and stock | Merchant-owned products, prices, costs, stock and stock movements | `BusinessProduct`, `StockMovement`, `src/lib/merchant-operations.ts` |
| Shop presentation | Showroom items, templates, shop collections and visual presentation | `ShowroomItem`, `ShopShowroom`, `ProductCollection` |
| Supplier catalogue | Private supplier catalogue and wholesale presentation | `SupplierCatalogueItem`, `WholesaleProgrammeProduct` |
| Discovery and search | Product search, shop search, ranking, location and recently added results | `src/lib/listings.ts`, `src/lib/discovery-ranking.ts`, search API routes |
| Buyer relationship | Saved products, saved searches, follows and category interests | `SavedProduct`, `SavedSearch`, `ShopFollow`, `CategoryInterest` |
| Enquiries and conversations | Buyer requests, message history, wholesale conversations and inbox state | `Enquiry`, `EnquiryMessage`, `WholesaleConversation` |
| Sales evidence | Recorded sales, sale lines, buyer confirmation and enquiry attribution | `Sale`, `SaleItem`, `SaleConfirmation` |
| Wholesale relationships | Supplier programme, retailer application, review, terms acceptance and partnership | `WholesaleProgramme`, `RetailerApplication`, `WholesalePartnership` |
| Affiliate network | Offers, partnerships, referrals, attributed conversions and lifecycle events | `AffiliateOffer`, `AffiliateConversion` |
| Analytics and growth | Daily engagement, search demand, repeat buyer aggregates and merchant next actions | `ListingDailyAnalytics`, `ShopSearchTermDaily`, `MerchantGrowthEvent` |
| Notifications | In-app lifecycle, push subscriptions, retry state, snooze and delivery | `Notification`, `PushSubscription`, `src/lib/push-delivery.ts` |
| Trust and safety | Reports, policy violations, moderation, appeals and audit history | `Report`, `PolicyViolation`, `AppealCase`, `AuditLog` |
| Media and advertising | Media assets/intents, entitlement, campaigns, creatives and stats | `MerchantMedia`, `MediaUploadIntent`, `AdCampaign` |
| External channels | Telegram merchant workflows; WhatsApp webhook foundation | Telegram webhook and assistant; WhatsApp webhook routes |

## Important implementation boundaries

### Stronger existing areas

- **Enquiry → conversation → recorded sale:** the core records and links exist; seller analytics report enquiry-to-sale conversion.
- **Sales and stock:** merchant sales update tracked inventory in a database transaction and create stock movement evidence. Idempotency protects retries.
- **Buyer confirmation:** sale confirmation is kept distinct from the seller's initial record.
- **Wholesale approval:** retailer applications, conditional product access, immutable accepted terms snapshots and communications are represented.
- **Physical shop attribution:** NFC/QR tag visits can be connected to enquiries and recorded sales where the workflow supports it.
- **Notifications:** notifications have lifecycle and push-delivery state, leases and bounded retry behaviour.

### Partial or gated areas

- **Business identity:** most ownership is still attached directly to a `User`; a fully independent business entity, memberships, branches and role-based staff model are design directions, not the current complete model.
- **Product identity:** public listings, operational business products, showroom items and supplier catalogue items are separate records with partial links.
- **Personalization:** buyer preference records exist, but the complete buyer-specific recommendation loop is not demonstrated as fully connected.
- **Media publishing:** technical records and upload foundations exist, but public publishing is gated by feature flags, entitlement and verification requirements.
- **WhatsApp:** the inspected webhook validates Meta challenge/signature and records inbound message IDs. It does not yet link merchants, import media, create drafts or publish products.
- **Finance and fulfilment:** operational sales and stock exist; complete accounting, settlement, order and delivery operations do not.

## Read these source documents alongside the code

- `docs/product/MUDAALA_CAPABILITY_OWNERSHIP_MAP.md`
- `docs/commerce/MUDAALA_BUSINESS_OPERATING_SYSTEM.md`
- `docs/COMMERCE_INTELLIGENCE_DATABASE_AUDIT.md`
- `docs/COMMERCE_INTELLIGENCE_ARCHITECTURE.md`
- `docs/architecture/MUDAALA_RECOMMENDATION_AND_PERSONALISATION_ENGINE.md`
- `docs/MUDAALA_MEDIA_AND_ADVERTISING_FOUNDATION.md`
- `docs/SHOPIFY_MUDAALA_PRODUCT_AUDIT.md`
