# Wholesale supplier catalogue — current implementation and acceptance gates

**Reviewed:** 2026-11-27 (Africa/Kampala)  
**Repository baseline:** `main` at `31e414eb7a09adb30f0ac2aa0befdd8ccf3af7e9`  
**Purpose:** Reconcile the supplier-only and wholesale-only product scenarios against the code that is actually on `main`. This is a current-state record, not approval to expand the wholesale product scope.

## Executive assessment

Mudaala already has a working foundation for supplier-only businesses and wholesale-only products. A supplier catalogue item is distinct from a consumer `Listing`; a wholesale programme product can refer to either source; and a supplier can turn off the ordinary retail storefront when it has no active consumer offers.

The earlier assumption that every wholesale product must be linked to a public retail listing is no longer true. That requirement was removed by the supplier-catalogue migration. The remaining work is primarily lifecycle completeness and real-browser acceptance, not a new supplier catalogue schema.

## What is implemented on current main

| Capability | Current evidence | Status |
|---|---|---|
| Private supplier product source | `SupplierCatalogueItem` is a separate Prisma model; it is not a consumer `Listing` and is excluded from ordinary Browse/listing flows. | Implemented |
| One business identity | Catalogue items belong to the existing `User` / business profile; no second supplier account type is introduced. | Implemented |
| Supplier-only business | `BusinessProfile.retailStorefrontEnabled` can be false. Public shop lookup and shop-page loading require an active profile with the retail storefront enabled. | Implemented in the model and public shop boundary |
| Retail or wholesale product source | `WholesaleProgrammeProduct` supports either `listingId` or `supplierCatalogueItemId`; the database check constraint requires exactly one source. | Implemented |
| Owner checks | The supplier programme API validates that every submitted product belongs to the signed-in supplier and is either an eligible active retail offer or an active supplier catalogue item. | Implemented |
| Public discovery | The public feed returns active, moderated supplier programmes. It can show public retail items and supplier items whose preview is enabled; supplier identity is derived from the business profile. | Implemented as programme discovery |
| Private terms | Public programme responses do not expose wholesale prices. Private supplier items can be omitted from public product previews; detailed offer terms are returned through the retailer application/approval flow. | Implemented |
| Explicit agreement | Retailers must explicitly accept the proposed terms before the partnership becomes active; accepted product/price snapshots remain stable when the supplier changes future programme terms or a public listing price. | Covered by integration tests |

### Relevant code and data boundaries

- `prisma/schema.prisma`: `SupplierCatalogueItem`, `WholesaleProgramme` and `WholesaleProgrammeProduct`.
- `prisma/migrations/20261122100000_supplier_catalogue_items/migration.sql`: creates the private supplier catalogue, makes the retail listing relation optional, adds the alternative supplier-item relation and enforces the exactly-one-source constraint. It also enables RLS and denies direct `anon` / `authenticated` table access.
- `src/app/api/my/supplier-catalogue/route.ts`: seller-authenticated read and create endpoints; creation requires an active, non-seed business profile.
- `src/app/api/my/wholesale-programme/route.ts`: owner-scoped programme save; resolves each product against the supplier's own retail listings or supplier catalogue items.
- `src/app/api/wholesale-programmes/route.ts` and `src/app/api/wholesale-programmes/[id]/route.ts`: public supplier-programme discovery and teaser detail. Public responses do not reveal negotiated wholesale prices.
- `src/lib/shop-visibility.ts` and `src/lib/shop.ts`: normal public shop visibility checks the retail-storefront flag. A supplier-only profile can therefore avoid appearing as an ordinary retail shop.
- `src/components/commerce/partnerships-view.tsx`: the existing Partnerships workspace combines retail offers and private supplier catalogue items in the supplier's “Products you supply” flow, and provides the “Find Suppliers” programme feed.
- `scripts/test-wholesale-partnerships.ts`: disposable integration journey covers both a public retail listing and a private supplier item, conditional product access, private product details and price, outsider denial, explicit acceptance, and immutable accepted terms after repricing.

## What is not yet complete or proven

1. **Supplier catalogue maintenance is incomplete.** The current route tree exposes `GET` and `POST` for `/api/my/supplier-catalogue`, but no item update or deactivation endpoint. The create schema does not let the supplier set or later update `availabilityStatus`. The current Partnerships interface can add and select supplier products, but does not provide a full edit/archive lifecycle for existing catalogue records.
2. **“Find Suppliers” is programme discovery, not a general supplier directory.** It discovers active published wholesale programmes with eligible products. A supplier business without an active programme is not independently discoverable through that feed. Whether a standalone supplier directory is needed remains a product decision, not an automatic implementation requirement.
3. **Browser acceptance remains separate from API/CI evidence.** The integration test uses disposable accounts and data; it does not replace a real responsive browser journey or a physical-device check.
4. **Availability and fulfilment remain supplier-provided information and direct-business arrangements.** The current catalogue does not prove stock reservation, confirmed fulfilment, payment, delivery tracking or a completed transaction.

## Acceptance sequence before expanding this area

Use disposable supplier, retailer and unrelated accounts. Do not use real customer accounts or destructive production data.

1. Create an active supplier profile with no active consumer listings; add a private catalogue item and confirm the ordinary public shop remains unavailable.
2. Add a wholesale supply programme using only private supplier catalogue items; publish it and confirm that it is discoverable as a supplier programme.
3. Repeat with public previews enabled and disabled. Confirm that only permitted teaser fields appear publicly and that wholesale price, private product details and private retailer relationships do not leak.
4. Apply as a retailer; verify the supplier can review the application and an unrelated account cannot inspect the application or private conversation.
5. Conditionally approve a limited product set. Confirm the retailer sees only the offered product details and terms, and cannot access unapproved catalogue items.
6. Require explicit retailer acceptance; verify the accepted snapshot remains unchanged when the supplier edits future programme terms.
7. Verify the same business can later publish a consumer listing without creating a second supplier identity, and confirm the intended retail storefront visibility.
8. On mobile and desktop, complete the supplier creation, programme publication, retailer application, decision and acceptance journeys; capture browser evidence separately from CI.

## Product decision boundary

The existing implementation supports:

- wholesale-only products that are not consumer listings;
- supplier-only operation without an ordinary retail storefront;
- one business operating both retail and wholesale supply;
- public supplier/programme discovery with controlled product previews; and
- private negotiated terms with explicit retailer acceptance.

Do not rebuild these capabilities or introduce a parallel supplier account/catalogue system. First close the catalogue maintenance and browser-acceptance gaps, then use real supplier and retailer feedback to decide whether a supplier directory independent of active programmes is justified.

No runtime code, database schema, production data, secrets, deployment settings or feature flags were changed as part of this review.
