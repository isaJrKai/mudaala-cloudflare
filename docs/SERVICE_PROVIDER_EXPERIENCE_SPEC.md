# Mudaala Service Provider Experience — Product & Engineering Specification

**Status:** Proposed; documentation-only foundation  
**Scope:** Service-only and mixed product/service businesses  
**Reconciled:** 2026-11-27 — specification ported; no current-source implementation audit performed  
**Release boundary:** No application code, schema migration, production data change, or deployment in this document.

## 1. Product decision

Mudaala should support service providers as first-class businesses without turning services into product listings.

A business account remains the identity and ownership boundary. A business may enable one or both capabilities:

- **Products:** existing listings, variants, stock and product enquiries.
- **Services:** service offerings, portfolio evidence, service enquiries, appointment requests, quotations and jobs.

A business with both capabilities uses one account, profile, public identity, contact channels and owner workspace. Product and service operations remain distinct.

Mudaala remains a discovery, communication and business-workflow platform. Do not imply that an enquiry is a booking, an accepted quote is payment, or a seller-recorded payment is verified by Mudaala.

## 2. Historical architecture findings — 2026-11-21

The source-code observations in this section were recorded against the repository on 2026-11-21. They are preserved as audit history, not asserted as a current `main` snapshot. Re-audit the current Prisma schema, routes, authorization helpers, storage and showroom code before implementation; do not infer that a field or route remains unchanged from this historical note.


The current Prisma schema has a single `BusinessProfile` per `User`, product-oriented `Listing` records, product `ListingVariant` records, `ShopShowroom` pages, and private `Enquiry` / `EnquiryMessage` records. There are no first-class service, appointment, quotation, portfolio-project or job models in the inspected schema.

The existing `Listing` model has product semantics such as OFFER/REQUEST, quantity, unit, stock availability and variants. It should not become the service domain.

Existing `Enquiry` is tied to a required `listingId`, so it cannot safely represent a service request without either a dedicated service request aggregate or a deliberate, separately reviewed refactor. Do not create fake product listings to host service enquiries.

The current showroom is seller-authored and can link product listings. It may inform presentation patterns, but service portfolio projects and service catalogues need their own semantics and should not be forced into product availability.

Reuse existing authentication, account ownership, business identity, image storage, public contact patterns, moderation, notifications and analytics only after checking each implementation's authorization and behavior.

## 3. Service operating patterns

Each service offering selects one primary fulfilment pattern. A provider may publish multiple offerings with different patterns.

### A. Appointment request

For salons, barbers, consultations, lessons, clinics and similar services.

Customer supplies the requested service, preferred date/time window, location mode (at provider / customer location / remote), optional notes and relevant contact method. The provider accepts, proposes another time, declines or asks for details. A request is not confirmed until the provider explicitly confirms it.

Initial release: request-and-confirm, not live slot inventory or instant booking.

### B. Quote request

For plumbing, electrical work, construction, repairs, catering and other variable-scope work.

Customer supplies the problem or desired outcome, area, timing, scope details and optional photos. The provider can ask questions, decline or issue a quotation. A quote has a clear scope, exclusions, price, currency, pricing basis, validity deadline and version. Customer acceptance applies to that exact version; edits create a new version and require renewed acceptance.

### C. Package enquiry

For photography, design, cleaning, events and other services with defined packages.

A package describes inclusions, exclusions, deliverables, duration, price basis and optional add-ons. Customer enquires about a package and supplies relevant date/location/context. A package enquiry does not silently reserve capacity.

## 4. Public provider experience

The public provider page should feel like a complete independent business website, not a generic directory card.

Recommended information hierarchy:

1. Business identity: name, speciality, genuine imagery, concise positioning and primary action.
2. Services: clear offering cards with price basis and service pattern.
3. Selected work: portfolio projects, separate from the service catalogue.
4. Service coverage: areas served and whether work is at the provider, customer's location or remote.
5. How it works: what happens after a request, expected response expectations only where the provider sets them.
6. Practical details: operating hours, relevant team information, FAQs and genuine customer feedback where available.
7. Contact and next action: request appointment, request quote or enquire about package.

Do not expose a provider's private home address. Store and display service coverage as an area/coverage description or deliberately coarse geographic region; a travelling provider need not publish a home pin.

Each service offering should have a stable, shareable public URL and appropriate page metadata. It should explain outcome, scope, exclusions, duration where meaningful, service location, customer preparation and price basis.

Supported price bases: FIXED, STARTING_FROM, HOURLY, PER_VISIT, PER_UNIT and QUOTE_REQUIRED. Store amounts as exact decimal money plus ISO currency; do not reuse floating-point product prices for quotations. A starting price must explain what it includes.

Portfolio projects are evidence, not offers. They may include a title, description, service category, completion period (optional), photos, and explicit customer-publication permission. Never invent clients, testimonials, project results or verification badges.

## 5. Provider workspace

Integrate service tools into the existing business workspace progressively. Do not add a permanent dashboard panel for every capability.

Suggested service workspace sections:

- **Overview:** requests needing a response, appointments awaiting confirmation, upcoming confirmed work and jobs needing an update.
- **Services:** offerings, packages, prices, service areas and publication state.
- **Requests:** appointment requests, quote requests and package enquiries.
- **Quotes:** drafts, sent versions, accepted/declined/expired states.
- **Jobs:** accepted work, schedule, progress and completion.
- **Portfolio:** published work examples and media permissions.
- **Business page:** identity, service coverage, hours and contact settings.

A mixed business sees its existing product tools and service tools within the same account. Keep the product catalogue and service catalogue distinct.

## 6. Domain model proposal

Names are conceptual and must be reconciled with current conventions before implementation.

### ServiceOffering
- id, ownerId, title, slug, description, category/taxonomy
- fulfilmentMode: APPOINTMENT | QUOTE | PACKAGE
- locationMode: PROVIDER_LOCATION | CUSTOMER_LOCATION | REMOTE | FLEXIBLE
- priceType, priceAmount (Decimal nullable), currency
- estimatedDurationMinutes (nullable)
- inclusions/exclusions and customerPreparation (validated structured content)
- serviceArea description / structured coverage (no private home address)
- status: DRAFT | PUBLISHED | ARCHIVED
- createdAt, updatedAt

### ServicePortfolioProject
- id, ownerId, title, description, category, photos, completedAt (optional)
- publication permission / provenance state
- status and timestamps
- Not coupled to a customer identity unless explicit permission and a justified need exist.

### ServiceRequest
- id, offeringId, ownerId, customerId (nullable for guest flow only if secure contact handling is designed)
- requestType, customer-provided details, preferred time window, service-area context
- status: NEW | NEEDS_INFORMATION | QUOTED | ACCEPTED | DECLINED | CANCELLED | EXPIRED
- response timestamps and audit events
- Customer contact data is private to the customer and provider; never public in discovery/search.

### ServiceQuote and ServiceQuoteVersion
- A quote aggregate with immutable numbered versions.
- Version fields: scope, exclusions, amount (Decimal), currency, validity deadline, proposed schedule, createdBy, createdAt.
- Acceptance/decline applies to one exact version and records actor + timestamp.
- Revisions never overwrite a version the customer has already accepted.

### ServiceAppointment
- Separate request/confirmation record linked to a ServiceRequest.
- requested window and confirmed start/end are distinct fields.
- status: REQUESTED | CONFIRMED | RESCHEDULE_REQUESTED | CANCELLED | COMPLETED | NO_SHOW.
- Initial release has manual provider confirmation; no claim of live availability.

### ServiceJob
- Created only from an explicitly accepted quote or confirmed appointment/package agreement.
- status: AGREED | SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED | DISPUTED.
- agreed scope and price snapshot; customer/provider notes and event history.
- Do not equate COMPLETED with PAID.

### ServicePaymentRecord (later, optional)
- Only if providers need to record external payment status.
- Clearly label as provider-reported, not Mudaala-processed or independently verified.
- Keep payment state separate from request, quote and job state.

All owner-scoped records require database ownership checks and runtime-role RLS policies. Use explicit foreign keys, indexes for owner/status/time inbox queries, idempotency for write operations, and append-only audit events for commercially meaningful state transitions.

## 7. Lifecycle and state boundaries

For quote-based work:

1. Customer submits a service request.
2. Provider asks for missing details, declines, or prepares quote version 1.
3. Customer accepts, declines or requests a revision.
4. Any revision creates a new immutable version.
5. Accepted quote creates an agreed job; schedule is confirmed separately.
6. Provider updates progress and records completion.
7. Payment, if recorded, remains a separate provider-reported state.

For appointment-based work:

1. Customer requests a preferred time.
2. Provider confirms, proposes a different time or declines.
3. Only explicit confirmation creates a confirmed appointment.
4. Rescheduling requires a new explicit agreement.
5. Completion/no-show/cancellation are recorded distinctly.

Do not use one generic OPEN/RESOLVED status for all these entities. Keep request, quote, appointment, job and payment states independent.

## 8. Privacy, security and abuse requirements

- Every mutation verifies authenticated ownership server-side; never trust client-supplied ownerId.
- Customers can read only their own requests/quotes/jobs; providers can read only requests addressed to their business.
- Cross-account IDOR tests are mandatory for every resource and nested route.
- Public endpoints return only published service details and explicitly public portfolio content.
- Do not leak customer phone, exact address, private photos, notes, quote drafts or messages through public pages, metadata, search, analytics or logs.
- Collect the minimum details needed for a service request. Explain why photos or location are requested.
- Customer photos and documents require access control and a retention/deletion policy.
- Portfolio publication requires provider confirmation of permission to publish customer/property imagery.
- Rate-limit request creation, messaging and quote actions; prevent duplicate submissions and spam.
- Moderation must be able to hide a service page and portfolio content without destroying the provider's private business records.
- Do not display “verified” or quality scores without a real, explainable verification process.
- Define cancellation, rescheduling, non-response, complaints and disputed-scope handling before a public launch.

## 9. API surface proposal

Use existing App Router/API conventions after route inspection. Candidate resource groups:

- `/api/my/services` — owner CRUD and publish/archive.
- `/api/services/:slug` — public published service detail.
- `/api/my/service-portfolio` — owner portfolio management.
- `/api/services/:serviceId/requests` — customer request creation.
- `/api/my/service-requests` — provider inbox and actions.
- `/api/service-requests/:id` — customer/provider scoped detail.
- `/api/service-requests/:id/quotes` — quote version creation and response.
- `/api/service-requests/:id/appointment` — request/confirmation/reschedule.
- `/api/my/service-jobs` and `/api/service-jobs/:id` — agreed work and progress.

These are proposed names, not a mandate to create duplicate routes if equivalent patterns already exist. Validate inputs with the repository's current Zod/version conventions and keep business logic out of route handlers.

## 10. Delivery plan and release gates

### Stage 0 — prerequisite release safety
Reconcile the current master checklist against current main and close or explicitly waive the outstanding P0 reliability, restricted database-role, secrets, owner/admin boundary and deployment gates. The checklist currently contains an execution freeze for unrelated feature work. Do not bypass it. The current schema's restricted runtime-role/RLS conventions must be followed for every new table.

### Stage 1 — service foundation
After the freeze is formally cleared:
- Add service capability flags or a validated business capability model without breaking existing accounts.
- Add ServiceOffering and ServicePortfolioProject.
- Add owner CRUD, publication, moderation and public service pages.
- Add migration/RLS/runtime grants and disposable-Postgres migration tests.
- Do not change existing product listing semantics.

### Stage 2 — enquiries and appointments
- Add ServiceRequest and request inbox.
- Implement appointment request + manual confirmation.
- Add private customer/provider detail and notifications.
- Test privacy, cross-account access, rate limits, idempotency and mobile flows.

### Stage 3 — quotes and jobs
- Add immutable quote versions, explicit acceptance and job creation.
- Add job progress, cancellation/reschedule paths and provider-reported payment records if justified.
- Test price arithmetic, version races, state transitions and audit history.

### Stage 4 — live scheduling and payments (separate decision)
Only after demand is demonstrated: staff/resources, real availability, conflict-safe slot reservation, reminders, deposits and payment integration. These are not prerequisites for the enquiry-first launch.

## 11. Acceptance criteria

- Existing product-only businesses, listings, variants, showrooms, enquiries and shop URLs continue working unchanged.
- A service-only provider can publish a service page and receive a private contextual request.
- A mixed business can publish products and services under one identity without mixing inventory and service capacity.
- Public service pages never expose private customer or provider location data.
- Appointment requests are visibly unconfirmed until the provider confirms.
- Quote versions are immutable; acceptance is bound to the exact version and expiry.
- Jobs arise only from explicit agreements; completion does not imply payment.
- All new tables have reviewed migrations, RLS, runtime grants and deny-by-default direct Data API policies consistent with the current security model.
- CI includes disposable-Postgres migration verification, API lifecycle tests, ownership/IDOR tests, public response privacy tests and browser/mobile journeys.
- Production migration, deployment and live verification are separate gates; no claim of completion based only on code or CI.

## 12. Open decisions before coding

1. Should a service-only provider be allowed to onboard without creating a product listing? Recommended: yes.
2. Should service requests require a Mudaala customer account? Recommended: allow a carefully rate-limited guest request only if secure contact verification and privacy controls are ready; otherwise require sign-in for the first release.
3. Which launch categories should be enabled first? Recommended pilot: home repairs/trades, beauty/personal care, photography/events and tutoring, selected based on provider research.
4. Should customer reviews be enabled immediately? Recommended: no; first define verified-work eligibility, moderation, dispute handling and anti-manipulation rules.
5. Should providers record external deposits/payments? Recommended: later, and clearly provider-reported.

---
**Implementation rule:** this specification is a product contract, not permission to bypass the current release freeze or deploy schema changes. The first coding PR must be narrowly scoped, additive, test-backed and based on the then-current `main`.

## Architecture reconciliation snapshot — 2026-11-21 (historical)

The specification was rechecked against the current `main` Prisma schema and production Worker configuration.

- `BusinessProfile.userId` is unique, so the existing business profile is the correct shared identity boundary for products-only, services-only and mixed businesses. Reuse its existing public identity/contact fields; do not create a second service-provider account or duplicate profile.
- `User.phone` is a required, unique, normalized E.164 account field. `BusinessProfile.phone` is a separate business contact field. The existing `PhoneVerificationChallenge` is a short-lived SMS proof used for sensitive Google-link/unlink reauthentication; its `verifiedAt` is not a durable `User.phoneVerifiedAt` state. The current Worker has `SELLER_GOOGLE_REQUIRED=false`. Do not treat Google linking or the existing challenge table as a general seller-phone-verification lifecycle, and do not show a phone-verified badge without a separate durable policy and evidence.
- Existing product `Listing.price` and `compareAtPrice` are floating-point fields. Service quotes must use a separate exact Decimal money representation as proposed; do not reuse product pricing or inventory semantics.
- `BusinessProfile.lat/lng` are already blurred before storage for shop discovery. Service coverage must remain a separate coarse service-area description/region; never publish a provider's private home location.

### Historical release boundary — 2026-11-21

The following operational metrics are a historical 2026-11-21 read-only snapshot, not the current production telemetry baseline. Current release gates and evidence are maintained in `docs/MASTER_CHECKLIST.md`. The current operational recheck recorded the execution freeze as active. Cloudflare recorded 38 historical `exceededCpu` events in the preceding 24 hours (36 HTTP 503, 2 status 0), concentrated on earlier Worker versions. The currently deployed version 363 returned 18 sampled HTTP 200 events and no `exceededCpu` outcomes in a separate 24-hour query, with maximum reported CPU of 540 ms. This is encouraging but too small a sample to declare the reliability gate closed; the cause of the older-version terminations is not established. The remaining backup, physical-device, feedback-delivery, legacy-thumbnail and phone-verification gates also remain open. This document remains documentation-only; do not start Stage 1 until the canonical master checklist formally clears the freeze.

