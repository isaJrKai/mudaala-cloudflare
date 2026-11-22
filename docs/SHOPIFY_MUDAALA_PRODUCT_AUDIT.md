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


## Permanent product philosophy: simple outside, powerful inside

This is a governing design and engineering rule for every Mudaala surface, workflow and future feature.

**Mudaala handles the complexity so the customer does not have to.** People should not need to understand Mudaala's internal organisation, data model, channels or commerce terminology to accomplish an ordinary task.

- A customer says, “I need a chair near me.” Mudaala handles location, matching, availability and ranking, then presents useful products and sellers. The customer should not first choose between listings, catalogues, showrooms or merchant types.
- A business owner says, “I want retailers to apply.” Mudaala guides the owner through the relevant requirements. Permissions, private pricing, agreement versions, eligibility and access control remain underneath.
- A person sees a choice only when their answer meaningfully changes the outcome. Otherwise, Mudaala selects a sensible default.
- Advanced controls are progressively revealed when they become relevant, not permanently exposed to everyone.
- Important costs, commitments, risks and consequences are explained clearly before the person commits.
- Related capabilities should feel like one coherent experience, not disconnected features, dashboards or navigation destinations.
- AI, automation, matching and recommendations should quietly reduce work; they must not create another layer of work or force users to learn internal system concepts.

**Premium means fewer decisions and greater confidence—not more controls.** The interface should adapt to the person's task and experience. Beginners should not face expert configuration, while experienced users can reach advanced controls when they need them.

Use this decision test for every existing or proposed feature:

1. Does it make the user's task easier, faster, safer or more valuable?
2. Is this choice genuinely necessary, or can Mudaala choose a safe, explainable default?
3. Can the system manage this complexity behind the scenes without hiding material costs or consequences?
4. Does this belong in an existing journey rather than becoming another standalone feature or dashboard?
5. Can the same outcome be delivered with fewer steps, terms and decisions?

If a control only exposes internal complexity, redesign or remove it. Do not copy Shopify's interface or feature count. Research what Shopify solves, understand the underlying user outcome, and deliver that outcome in the simplest Mudaala-native way. This principle applies equally to customers, retailers, wholesalers, service providers and platform operators.

## Complete Shopify-informed review — remaining scope

PR #370 completed a focused first review; it did not complete this wider evaluation. The remaining work is one coordinated audit of the existing product, not an instruction to build every Shopify capability.

| Area | Evaluate against Shopify and real user outcomes | Required Mudaala decision |
|---|---|---|
| Storefronts | Premium storefront composition, navigation, product presentation, mobile usability, sharing and conversion clarity | Identify existing strengths, broken/incomplete paths and gaps without copying Shopify's UI |
| 20 showroom templates | Each template as a standalone, independently art-directed customer-facing shop with real inventory, seller contact, responsive design, shareable URL and social metadata | Verify every template individually; distinguish a theme preview from a complete published showroom |
| Merchant experience | Product creation/editing, inventory, pricing, collections, customer relationships, enquiries, shop operations and onboarding | Check whether a merchant can complete common jobs without learning internal Mudaala structure |
| Customer experience | Guest discovery, search, local relevance, product detail, recommendations, seller identity, trust, contact and return journeys | Test natural-language/customer-intent journeys and sensible defaults; do not force users to choose internal content types |
| Payments | Supported payment methods, payment instructions, records, receipts, invoices, payment status and reminders | Separate records and handoffs from actual payment processing; never imply money moved when it did not |
| Orders | Retail and wholesale requests, order confirmation, status, history and repeat orders | Establish what exists, what is a direct merchant handoff and what is genuinely missing |
| Fulfilment | Dispatch, delivery arrangements, tracking, proof of receipt and completion | Evaluate whether the workflow is useful and truthful for Mudaala's markets and operating model |
| After-sales | Returns, cancellations, disputes, issue resolution and reordering | Identify essential trust/safety needs without importing an unsuitable enterprise workflow |
| International readiness | Merchant/customer expectations, currency and price clarity, accessibility, localisation, performance and commerce standards | Record practical blockers and market-specific requirements; do not assume every Shopify enterprise feature is needed |
| Admin and platform operations | Moderation, support, auditability, access boundaries, analytics and operator workflows | Ensure operational power is available to staff without leaking complexity into customer/merchant journeys |
| Connected channels and intelligence | Web, Telegram, NFC/QR, AI, alerts and cross-channel identity/context | Verify one coherent underlying business identity and permissions; channels should simplify access, not create parallel systems |

### Audit method and evidence standard

For each area, inspect the current implementation before recommending changes. Trace the real user journey across UI, routes, APIs, data model, permissions and connected channels. Compare the user outcome—not just the feature name—with Shopify's current documented capability and, where useful, credible merchant/customer experience evidence.

Record every finding in one consolidated register using these statuses:

- **Implemented and verified:** working end-to-end with reproducible evidence.
- **Implemented, incomplete or broken:** code exists but the complete user journey or important edge cases fail.
- **Missing — essential:** a demonstrated user need or trust/safety requirement is blocked.
- **Missing — defer:** useful but not necessary for the current product or market.
- **Not appropriate for Mudaala:** would add complexity, cost or a business-model mismatch without sufficient user value.
- **Not yet verified:** evidence is insufficient; do not describe it as complete or missing.

Every finding must include the affected user, exact journey, evidence/source, severity, recommended disposition, dependencies and a test that would prove resolution. Separate code/automated evidence from real-browser, real-device and production evidence. Do not use real customer accounts or destructive production test data.

### Execution order

1. Complete a read-only inventory and journey map of the current product, including all 20 showroom templates.
2. Run the Shopify-informed comparison across every area above and record evidence in the consolidated register.
3. Test the highest-risk existing journeys in a controlled browser environment, beginning with wholesale privacy, offer acceptance and first-order gates.
4. Prioritise defects and essential gaps by user harm, trust, frequency and business impact—not by feature count.
5. Implement only approved, bounded fixes or essential gaps, reusing existing systems and preserving the product philosophy above.
6. Run automated tests, account-isolation/privacy tests, responsive browser tests and relevant end-to-end acceptance tests.
7. Deploy only changes that pass the release gates; then verify the actual production journeys and update the register with evidence.

**Completion means the audit register is fully classified and every essential/high-severity finding is either fixed and verified or explicitly blocked with its owner and evidence.** It does not mean implementing every Shopify feature. No new feature should be started merely because Shopify offers it.


### Initial implementation inventory — showroom templates

The source inventory confirms 20 registered template IDs in `src/lib/showroom/templates.ts`. However, all published showroom pages currently render through the same `StandaloneShowroom` component in `src/components/showroom/standalone-showroom.tsx`. Template-specific configuration changes hero treatment, product layout, typography, image ratio, surface and accent; it does not select 20 independently implemented page compositions. The seller selector in `src/app/seller/showrooms/page.tsx` uses template-specific tile arrangements and descriptions, but its previews are abstract layout blocks rather than a rendering of each completed customer-facing showroom.

This is a **verified implementation finding**, not yet a final quality verdict: the shared renderer may be a reasonable technical foundation, but the 20 customer experiences must be checked against the agreed requirement that each showroom stand alone as a distinctive, complete, premium shop. The audit must test each template with real shop content and products at desktop and mobile widths, including navigation, product detail/contact handoff, empty/low inventory, share metadata and published URL. Do not count 20 configuration records as proof of 20 finished showroom experiences.

The existing showroom test, `src/lib/showroom/templates.test.mjs`, verifies the count of 20, unique IDs, presence of descriptive configuration fields and at least 16 distinct configuration signatures. It does **not** render each template, assert that declared navigation/image treatments are applied, exercise the seller preview, or test published customer journeys at mobile and desktop sizes.

Further code-level observations:

- The renderer consumes the template's ID, hero, product layout, surface, accent and name, but the declared `navigation`, `imageTreatment` and `artDirection` values are not applied as independent runtime systems in the customer-facing renderer. The navigation is currently a shared Products / About / Contact structure.
- The seller's template cards describe each art direction but render abstract geometric blocks, not a populated example using the actual customer-facing template.
- The preview and published page do reuse the same `StandaloneShowroom` renderer, which is a useful consistency foundation. The public page also has canonical metadata and social preview metadata, and the API limits published products to active, unexpired, non-seed offers owned by that shop.
- Each product card links to the existing Mudaala listing detail route. This preserves the current enquiry/contact model rather than introducing a separate showroom checkout.

**Preliminary classification:** the code contains 20 template-specific visual recipes, including per-template hero composition, product grid, typography, image ratios and some header styling. A shared renderer is an implementation choice, not evidence that the 20 designs are generic or incomplete. The remaining question is visual and functional quality: no current automated test renders all 20, captures their real storefronts or verifies their distinctiveness with populated inventory at desktop and mobile sizes. Treat the 20 as **implemented in code; visual/browser acceptance not yet verified**. Do not redesign them solely because they share a renderer.

Shopify's own documentation treats themes as distinct styles/layouts/experiences and describes page templates as section/block compositions that can be rearranged and reused. It also recommends customer-facing preview before launch and clear menus for products, collections and business information. Relevant official references: [Shopify themes](https://help.shopify.com/en/manual/online-store/themes), [theme structure](https://help.shopify.com/en/manual/online-store/themes/theme-structure), [previewing and setting up an online store](https://help.shopify.com/en/manual/online-store/setting-up), [store navigation](https://help.shopify.com/en/manual/online-store/menus-and-links/understanding-navigation).


A specific example of the simplicity principle exposes a small but meaningful discovery gap: Browse currently requires the buyer to tap **Near me** to request browser location. The search parser removes the word `near` as a stop word, so typing a query such as “chair near me” searches for the product but does not activate nearby ranking or request location. This is privacy-conscious by default, but it does not yet fulfil the explicit “near me” intent without a second control. Treat this as a candidate journey improvement: when the user explicitly asks for “near me” or equivalent location intent, explain/request location in context, apply proximity ranking if granted, and preserve ordinary browsing if denied. Do not request location on app open or for searches without location intent.

### Initial implementation inventory — products, discovery, payments and commerce lifecycle

The repository already contains meaningful commerce building blocks:

- Customer Browse supports product discovery, category preferences, nearby/location-aware results, saved searches, recommendations, shop discovery and a local basket.
- Listing detail supports product variants, stock/availability signals, seller identity, private in-app enquiries and buyer-to-seller messages.
- The basket groups items by shop, refreshes listing status before handoff, calculates an estimate and offers an in-app enquiry or a mobile-money instruction sheet.
- Sellers have a separate business stock ledger, stock movements, low-stock thresholds, manual completed-sale recording by channel, revenue/profit summaries and CSV exports.
- Enquiries are durable private conversations between buyer and merchant; the merchant receives a notification. This is more than a simple external WhatsApp link.

The boundary is important:

- The payment sheet gives the buyer the seller's self-reported MTN/Airtel merchant code or phone number, an estimated amount and safety instructions. MTN USSD prefill is supported where safe. The code is not independently verified, Mudaala does not collect payment, and the app does not receive a payment result.
- The basket is a buyer-side shortlist and payment/enquiry handoff, not a confirmed order. The repository's route inventory contains no dedicated customer order lifecycle API for placing, confirming, tracking or closing orders.
- `/api/my/sales` records a **completed sale entered by the merchant** for a channel such as in-person, WhatsApp, phone or Mudaala. It decrements the seller's separately managed business stock when tracking is enabled. It is a business ledger, not a buyer order created by checkout.
- Stock movements support a `RETURN` adjustment, but that is an inventory adjustment, not a customer return request, exchange, refund or dispute workflow.
- No invoice/receipt generation, buyer-facing order history, fulfilment status workflow, shipment tracking or customer self-service returns workflow was identified in the route/component inventory reviewed so far.

**Preliminary classification:** product discovery, product variants, enquiry conversations, seller inventory records, sales ledger and direct mobile-money handoff are implemented capabilities. A unified order-to-fulfilment-to-after-sales lifecycle is **not present as a complete workflow**. This may be an intentional product boundary for Mudaala's current relationship-first model; it must not be automatically treated as a defect or an instruction to build Shopify checkout.

Shopify's official references for this comparison: [Products and product management](https://help.shopify.com/en/manual/products), [inventory tracking](https://help.shopify.com/en/manual/inventory-and-locations/setup), [order management](https://help.shopify.com/en/manual/fulfillment/managing-orders), [fulfilment](https://help.shopify.com/en/manual/fulfillment), [returns and exchanges](https://help.shopify.com/en/manual/fulfillment/managing-orders/returns), and [Markets/international selling](https://help.shopify.com/en/manual/markets).

A positive architecture decision to preserve: customer discovery and merchant management use different navigation surfaces. The merchant sidebar is shown only while the merchant is managing their shop, the mobile bottom navigation changes to workspace actions in merchant views, and the business dashboard is lazy-loaded until opened. This is a concrete example of keeping operational complexity out of the initial customer experience. Do not collapse the two roles into one large universal navigation menu.

### Initial implementation inventory — merchant workspace and inventory consistency

The merchant workspace already follows several parts of the agreed product philosophy: the My Business page prioritises active listings, enquiries, shop view and adding a product; deeper insights, business records, wholesale partnerships and MVP tools are grouped under a collapsible “More business tools” area. Settings are grouped and searchable rather than presented as one unstructured list. The product publish/edit flow supports product/service category-specific fields, photos and seller-managed variants. Service listings explicitly support quote enquiries when a price is not set.

There are still important consistency boundaries to verify:

- The `BusinessProduct` stock/sales ledger has an optional unique `listingId` relation, but the business-records creation flow creates standalone business products. The listing variant documentation explicitly states that variant stock is not connected to the BusinessProduct/SaleItem/StockMovement ledger.
- Listing-level availability and variant-level stock are managed on the public listing side; manual business stock/sales are managed in the separate ledger. Do not assume a stock change in one system updates the other.
- Variant products currently bypass the local basket because basket lines are keyed only by listing ID; the buyer is directed to send an enquiry for the exact selected variant instead. This is an explicit safety limitation, not an accidental missing button.
- Settings currently expose English as a read-only language value, so full multilingual merchant/customer experiences are not yet implemented.

**Preliminary classification:** the merchant dashboard's progressive disclosure is a positive example to preserve. Inventory consistency across public listings, variants and business records is a documented incomplete integration; multilingual readiness is not complete. Neither should be solved by adding more permanent dashboard controls. First decide which seller task needs a single source of truth and what the customer should see.


### Consolidated evidence register — first pass

This is an initial code-evidence register, not the final audit result. Browser/device checks and remaining code areas can change classifications.

| Area | Initial classification | Evidence and next proof |
|---|---|---|
| Wholesale partnership | **Implemented; browser verification outstanding** | PR #370's API integration suite covers applications, ownership/privacy, conditional approval, acceptance, first-order gates and saved terms. Run the full wholesaler/retailer/unrelated-account journey in a controlled browser. |
| 20 showroom templates | **Implemented in code; visual/browser verification outstanding** | 20 stable IDs and template-specific hero, grid, typography, image-ratio and styling recipes exist. The shared renderer is not itself a defect. Render every template with populated content at desktop/mobile, compare visual distinctiveness, and test its complete customer path. |
| Browse/search | **Implemented, incomplete** | Search handles product concepts and natural-language price intent; location-aware ranking exists behind Near me. “Near me” in the query does not currently trigger location intent. Test product, price, multi-term and local-intent queries. |
| Product variants | **Implemented, intentionally limited** | Seller editor/API and buyer selection/enquiry snapshot exist. Variant items do not enter the basket and variant stock is not reserved/decremented or reconciled to the business stock ledger. Validate current experience; decide if the limitation is acceptable before expanding. |
| Seller inventory and sales | **Implemented, separate records** | BusinessProduct, StockMovement and manual Sale/SaleItem ledger support stock, low-stock and recorded sales. Public listing/variant stock is not a single reconciled inventory source. Verify common merchant tasks and decide whether linkage is essential. |
| Payment | **Implemented as a direct handoff, not processing** | Basket can show the seller's self-reported mobile-money details and safety guidance; Mudaala does not collect money or receive a payment result. Preserve clear truthfulness; do not call this completed payment processing. |
| Orders, fulfilment, returns and refunds | **Missing as a unified lifecycle; defer pending decision** | Basket is a local shortlist/enquiry/payment handoff; manual Sale is a merchant-entered completed-sale record. No buyer order, fulfilment tracking, invoice/receipt, refund or customer return workflow was found in the route inventory. Determine the smallest necessary workflow from evidence; do not copy Shopify checkout by default. |
| Merchant workspace | **Implemented; browser verification outstanding** | Core actions are prominent; deeper business tools are collapsed. Test first-time and experienced merchant tasks on mobile and desktop. |
| Settings and platform administration | **Code-reviewed; browser verification outstanding** | PR #370 documents grouped settings and admin controls. Verify role boundaries and the actual workflows in browser sessions. |
| Telegram, AI and NFC/QR | **Code-reviewed; cross-channel acceptance outstanding** | Existing integrations reuse shop/listing identity with explicit linking and permissions. Verify key handoffs and ensure no channel leaks private wholesale data or creates duplicate business records. |
| International readiness | **Multi-country commerce: not appropriate for the current Uganda-first scope; localization: defer pending local evidence** | The current product is deliberately Uganda-only (registration, country, location taxonomy and UGX defaults); business-record creation uses UGX. Shopify Markets' multi-currency and cross-border shipping model depends on payment/shipping infrastructure Mudaala does not claim to provide. Do not build global markets or currency conversion now. Separately research whether local language support, accessibility and low-bandwidth performance are essential for Ugandan customers. |

The final register must add severity, affected user, dependencies, owner, and a reproducible acceptance test to each incomplete, missing-essential or not-yet-verified item.

### International scope decision

The codebase's current country and phone validation are deliberately Uganda-only, and the merchant business-record flow defaults to UGX. This matches Mudaala's present market rather than indicating an accidental failure to copy Shopify Markets. For the current product, classify multi-country markets, cross-border tax/shipping and multi-currency checkout as **not appropriate now**. Revisit only when Mudaala has a defined second market and the required local payment, fulfilment and compliance partners. Local-language support, accessible interactions and low-bandwidth/mobile performance are separate questions and should be researched with Ugandan users rather than bundled into “international readiness.” Shopify's Markets documentation also makes clear that currency acceptance and shipping setup depend on the merchant's payment processor and regional shipping configuration; those assumptions do not transfer automatically to Mudaala's direct merchant handoff model.

The showroom editor and published page reveal more specific experience gaps to verify:

- The showroom data schema accepts up to eight content sections, but the seller editor exposes only one optional featured section plus a single story field. Some template promises (for example, collection chapters, maker/process storytelling or category-led navigation) therefore cannot yet be authored as fully distinct content structures through the current editor.
- The template catalogue declares five navigation styles, but the renderer currently presents the same Products / About / Contact navigation for every template. The `navigation` field is not read by the renderer. Likewise, `imageTreatment` is not read directly; image ratios and selected shapes are hard-coded by template ID.
- Seller cards provide stylised design thumbnails and descriptive text, but not a live rendering with the merchant's own inventory. The seller must save a draft and open its preview to see the real page.
- The editor explicitly requires separate showroom photo uploads and does not automatically reuse existing product listing photos. This may protect art direction, but adds setup work and should be tested against the “Mudaala handles the complexity” principle.
- A published showroom links each selected product to its existing listing detail page. This is consistent with Mudaala's enquiry/contact handoff and avoids pretending to offer showroom checkout. The showroom itself does not expose a direct phone/WhatsApp action; customers reach seller contact through a product detail. The public API correctly includes only the owner's active, unexpired, non-seed offers that were selected for that showroom.
- The public page has canonical, Open Graph and Twitter metadata. The private draft preview and published page use the same renderer, which should help keep them consistent.

These are **specific implementation limitations or unverified behaviours**, not a conclusion that all 20 designs are poor. The browser audit should decide which promises matter to the intended merchant/customer journey and which should remain intentionally simple.

### Additional Shopify comparison areas — retention, promotion, channels and operations

The first scope list was not broad enough to cover the full Shopify merchant operating model. Include these areas in the same audit, while retaining Mudaala's product boundaries:

| Area | Shopify capability to study | Mudaala questions |
|---|---|---|
| Customer accounts and retention | Customer profiles, account pages, order history, reordering, self-service returns and customer segments | Keep browsing account-free. Evaluate whether saved products, saved searches, shop follows, messages and enquiries already cover the useful relationship needs. Do not create forced customer accounts just to imitate Shopify. |
| Reviews and trust | Review/reputation extensions, customer service and fraud/trust signals | Inventory existing moderation, reporting, appeals, merchant identity and relationship history. There is no public star-rating/review workflow in the reviewed product; decide whether structured feedback is essential and how abuse/fake reviews would be handled before adding ratings. |
| Promotions and pricing | Sale prices, discount codes, automatic discounts, product/collection eligibility and market/customer restrictions | Mudaala already has seller-set prices, compare-at prices and private wholesale pricing. There is no general coupon/discount-code redemption flow. Evaluate simple transparent promotions only if they help the current enquiry/handoff model; gift cards and checkout discounts are not a default requirement without order/payment processing. |
| Marketing and automation | Customer segmentation, email/SMS campaigns, abandoned-checkout recovery and workflow automation | Mudaala has saved-search alerts, shop/customer notifications, merchant nudges, Telegram and shareable shop/product links. Determine which local merchant growth tasks are underserved; do not add campaign builders or email marketing merely to match Shopify. |
| Analytics and reporting | Store traffic, sales, order, customer and marketing reports | Mudaala has listing/shop views and call, WhatsApp, share and contact engagement, plus a separate manually recorded sales/profit ledger. Identify what is measurable today and avoid claiming orders, conversion or unique reach where those events are not recorded. |
| Sales channels and physical retail | Unified online channels, Shopify POS, customer profiles and in-person checkout | Compare Mudaala's web discovery, public shop/showroom URLs, QR/NFC identity, Telegram and WhatsApp handoffs. POS checkout and payment processing are not part of the current Mudaala promise; determine whether any lightweight physical-to-digital workflow is missing. |
| Staff roles and permissions | Staff accounts, role templates and granular permissions across products, inventory, customers, orders, analytics and finance | Mudaala's merchant workspace is owner-centred. Assess whether multi-staff access is a real need for current Ugandan shops; defer enterprise staff-role systems until evidence supports them. |
| Search visibility and content | Search engine optimization, structured product content, storefront metadata and channel sharing | Verify that public shop, listing and showroom pages are indexable, shareable and accurate. Showroom pages already have canonical and social metadata; test actual rendered metadata and preview/published parity. |

Relevant Shopify official references: [customer accounts](https://help.shopify.com/en/manual/customers/customer-accounts/), [customer profiles and segments](https://help.shopify.com/en/manual/customers), [discounts](https://help.shopify.com/en/manual/discounts), [marketing automation](https://help.shopify.com/en/manual/promoting-marketing/create-marketing/automation-tools), [store roles and permissions](https://help.shopify.com/en/manual/your-account/users/roles/permissions/store-permissions), [Shopify POS and all-plan features](https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/features-on-all-plans), and [analytics](https://help.shopify.com/en/manual/reports-and-analytics).

### Initial findings — retention, trust and growth

- Customer relationships already have useful primitives: guest discovery, saved products, saved searches, shop follows, in-app enquiries/messages and notifications. These support repeat discovery and direct relationships without forcing an account before browsing.
- No public product-review or star-rating workflow was found in the code search. Mudaala instead has shop/listing reporting, moderation, appeals and private customer conversations. A public review system should not be added without a trust/abuse design and evidence that it improves buyer decisions.
- Public listings support seller-set prices and optional compare-at prices; wholesale offers have private price rules. A general discount-code engine, gift-card system and checkout discount redemption were not found. They are not current essentials while Mudaala uses direct merchant handoffs.
- Merchant analytics already distinguish listing views and engagement actions from manually recorded sales. The dashboard explicitly avoids claiming these are confirmed orders or profit. There is no reliable order-based conversion or customer lifetime value dataset because Mudaala does not yet have a buyer order ledger.
- Existing channels are intentionally hybrid: web, public shop/showroom URLs, QR/NFC, Telegram and WhatsApp/contact handoffs. Treat this as Mudaala's channel model, not an incomplete Shopify POS clone.
- The current owner-centred merchant account and separate admin roles do not establish a need for full staff/role management. Defer unless shops with employees demonstrate the need.


## New wholesale product-model questions — not yet a feature decision

The current Mudaala implementation confirms both scenarios raised in product discussion and makes the gap specific:

- A retailer programme product is stored as `WholesaleProgrammeProduct` with a **required** `listingId` relation to a public `Listing`. The wholesaler editor selects only the wholesaler's active OFFER listings.
- The save API verifies that every selected item is the wholesaler's own active, published offer. A wholesale price must be lower than the current public listed price when a listed price exists.
- Public programme discovery and programme detail only return active programme products whose linked public listing is active, non-seed and unexpired. Therefore an unlisted wholesale-only product cannot currently be offered through this workflow.
- A wholesaler must have an active Mudaala shop profile to create a programme. The product currently assumes a shop/merchant identity, even where the wholesaler may not want to appear in consumer-facing Browse or sell individual pieces.
- The current Partnerships area already has a “Find programmes” discovery tab, but it discovers retailer programmes rather than a broad supplier directory. It is not yet the wholesaler-discovery destination described below.

### Scenario A — wholesale-only stock, not listed in the consumer marketplace

A wholesaler physically holds a product and wants independent retailers to sell it, but has no reason to publish it as a single-unit consumer offer on Mudaala. Examples: a carton, bale, wholesale pack, bulk food item, special retailer-only product, house-brand product or a product reserved for selected retail partners.

The wholesaler should be able to create a private wholesale catalogue item without publishing a retail listing. The item still needs enough information for a retailer to assess it: product name, category, description/specification, photos if available, wholesale unit/pack, minimum quantity, pack increment, availability/lead time, and wholesale price or “request price” where appropriate. The wholesaler can decide whether that item is:
- available to all eligible retailers after connection/approval;
- shown as a product teaser in wholesale discovery with price and full terms private;
- visible only to selected approved retailers; or
- private and added to a retailer's proposed offer by direct invitation.

This must be separate from a consumer-facing listing. A wholesale-only item must never leak into Browse, public shop pages, ordinary product search, consumer recommendations or public product feeds. It must still participate in account-scoped permissions, applications/approval, conditional product access, accepted terms snapshots and the before-first-order requirements. The current public-listed-price comparison rule must be replaced or made optional for items that have no retail price; no artificial retail price should be invented.

### Scenario B — wholesale-distribution business, not a consumer retailer

Some wholesalers primarily distribute to shops and resellers. They may sell by carton, sack, bale, case or minimum order only. They do not want individual consumers enquiring to buy one piece, and do not want their wholesale operation presented as an ordinary retail shop.

The business should be able to identify its Mudaala role as one of:
- retail seller;
- wholesaler/supplier;
- both retail seller and wholesaler.

A wholesale-only supplier should be discoverable in a **Wholesalers / Suppliers** area, likely under the existing Partnerships destination, without needing to publish consumer listings or appear as an ordinary retail shop. The supplier profile can expose business identity, categories supplied, coverage/delivery or collection area, opening minimum, supply capability and a wholesale catalogue preview. Retailers can discover, shortlist and apply/request a connection; supplier approval then controls access to private catalogue items and negotiated terms. This should not require shoppers to understand the wholesale system or clutter the main Browse experience.

A wholesale-only business may still need an authenticated Mudaala account, a business identity/profile and moderation/trust checks. “Not a consumer-facing shop” must not mean anonymous or unaccountable. The product should distinguish a private supplier profile from a public retail storefront.

### Scenario C — blended wholesaler/retailer

A business may sell individual units to consumers and sell the same or different products in bulk to retailers. It needs one business identity with separate retail and wholesale availability:
- retail listings remain visible to ordinary shoppers under the seller's chosen publishing rules;
- wholesale-only catalogue items remain restricted to supplier/retailer contexts;
- a listed retail product can have a separate wholesale unit/pack, minimum quantity, pack increment, and price;
- a wholesale offer can reference an existing retail listing when useful, but should not be forced to do so.

This should avoid duplicate product records where one underlying item has both channels, while preserving separate retail and wholesale commercial terms and stock/availability rules. The audit should establish whether that can be done safely with the existing Listing model or requires a distinct supplier-catalogue entity and optional listing relation.

### Shopify direction and the most relevant analogue

The closest Shopify analogue is **Shopify Collective**, not only Shopify B2B catalogs:

- Collective provides a retailer-facing discovery area where retailers browse/search suppliers and products by category, inspect supplier profiles and product details, request access/pricing, or instantly import products from a supplier's public price list.
- Suppliers can discover retailers too, invite them, share private price lists, or make a public price list available for eligible retailers.
- Shopify states that a supplier does **not** need a customer-facing online store to use Collective: the supplier can operate through Shopify admin, share products, fulfil retailer orders and receive payment without an online store.
- Collective supplier discovery also states that products published to the supplier's online store can be visible to retailers even when they are not in a price list, allowing retailers to enquire. This is different from a truly unlisted/private catalogue item.
- Shopify B2B catalogs provide a separate related pattern: a merchant can make products available only to B2B buyers and exclude them from D2C catalogs, while keeping access and pricing tied to authenticated company customers. That solves channel-specific visibility for products that exist in the merchant's Shopify product catalogue; it is not the same as a public supplier directory.

- **Uganda availability limitation:** Shopify's current Collective supported-country list does not include Uganda, and its supported-currency list does not include UGX. Supplier eligibility also requires Shopify Payments setup and active payouts. Therefore Collective is a strong reference architecture, but it is not currently a viable direct operating channel for a Uganda-based Mudaala supplier using UGX under the published eligibility requirements. Ask Shopify whether this is planned to change, but design Mudaala's own supplier workflow independently.

For Mudaala, Collective is therefore the stronger reference for **supplier discovery, wholesale-only suppliers, retailer-supplier connections and price-list access**, while Shopify B2B catalogs are the reference for **private product availability and account-specific terms**. We should compare the user outcomes and constraints, not copy the operational checkout, fulfillment or payment machinery.


Shopify source material used for this comparison:
- [Shopify Collective overview](https://help.shopify.com/en/manual/online-sales-channels/shopify-collective)
- [Retailer supplier discovery, product discovery and request pricing](https://help.shopify.com/en/manual/online-sales-channels/shopify-collective/retailers/invitations)
- [Supplier discovery and retailer profiles](https://help.shopify.com/en/manual/online-sales-channels/shopify-collective/suppliers/discovery)
- [Supplier invitations and price lists](https://help.shopify.com/en/manual/online-sales-channels/shopify-collective/suppliers/invitations)
- [B2B-only products and catalogs](https://help.shopify.com/en/manual/b2b/markets/catalogs)
- [B2B store types: blended versus dedicated](https://help.shopify.com/en/manual/b2b/getting-started/store-type)

### Questions to put to Shopify

1. Can Shopify Collective suppliers participate and be discovered when they do not operate a customer-facing retail storefront? What public supplier profile and minimum business information are required?
2. What exactly must exist before a product can be shared with retailers? Can a supplier create a wholesale-only catalogue item that is not published to the supplier's consumer Online Store or any D2C channel?
3. Can a retailer browse a supplier's wholesale-only products before connecting, while prices, availability, and full terms stay hidden until the supplier grants access?
4. How do Collective public price lists, private price lists, “request pricing” and product discovery differ in visibility, approval and access control?
5. Can a single supplier product be offered to consumers in retail units and to retailers in separate wholesale units/packs, with distinct price, minimum quantity, pack increment and availability?
6. How should product availability and inventory behave when a supplier item is shared with several retailers? Does Collective reserve/allocate stock, or does the supplier retain responsibility for confirming availability?
7. Can a business operate as supplier-only, retailer-only or both, without maintaining a consumer storefront for supplier-only operation?
8. What profile, compliance, trust or eligibility requirements govern supplier discovery and retailer access? Can a supplier restrict discovery by geography, category or approval?
9. What happens to a retailer's imported product, margin/price and customer order when the supplier changes or withdraws the shared product/price list?
10. Which Collective capabilities are available in Uganda and East Africa, including country/currency eligibility, supplier discovery, retailer discovery, payment, shipping and order support? What is unavailable or restricted by market?
11. Is there a supported Shopify API/data model for a custom supplier directory, wholesale-only catalogue, private product visibility and retailer-supplier connection workflow? Which entities and permissions should be modelled separately?
12. If the desired experience is a local multi-supplier wholesale marketplace rather than a Shopify store's own B2B channel, would Shopify recommend Collective, B2B catalogs, a custom app, or another architecture—and why?

### Mudaala working hypothesis — for evaluation, not approval

The promising direction is a **wholesale discovery area within Partnerships**, with two related but distinct experiences:

- **Find wholesalers:** retailers browse supplier profiles and categories/products, see useful public supplier information, then request access/apply. They do not have to find a public retail listing first.
- **Manage wholesale supply:** wholesalers manage a supplier profile, a wholesale catalogue (which can include items not on retail Browse), retailer standards/applications, private price lists/offers, approvals and accepted terms.

Keep the existing one-to-one retail storefront and the wholesale-only supplier identity separate at the presentation/permissions level, while allowing one business account to operate both. Product availability and prices should be disclosed at the correct stage. Do not expose competitors' private retailer relationships, wholesale prices or applications. Do not imply inventory reservation, payment, fulfilment or a confirmed transaction unless Mudaala actually implements that step.

**Decision gate:** use Shopify Collective and B2B as research references first. Then decide the smallest Mudaala-native product model that supports supplier-only, blended and wholesale-only product scenarios. Do not implement a wholesaler directory or new catalogue schema until this comparison and the current wholesale browser acceptance have been completed.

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
