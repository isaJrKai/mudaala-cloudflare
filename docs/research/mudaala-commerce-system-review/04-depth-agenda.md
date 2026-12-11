# 04 — Recommended Depth Agenda

This is a proposed order of investigation and strengthening. It is intentionally not a feature roadmap with automatic approval to build every item.

## Principle

**Strengthen the records and workflows that existing capabilities depend on before increasing system breadth.**

A change should begin with observed merchant/buyer problems, a current-state code trace, data ownership, measurable acceptance criteria and a reversible implementation plan.

## Priority 0 — Establish the truth of the current system

Before architectural changes:

1. Reconcile current production schema and migration history against Prisma and Git.
2. Profile important data quality issues safely: duplicate or orphaned product references, state values, price representation, stock/listing availability mismatch and media references.
3. Verify the real production configuration and status of scheduled jobs, notifications, moderation providers and external integrations.
4. Complete the approved backup and isolated restore process, including the separate Auth and Storage recovery paths.
5. Record which customer workflows have been tested on real mobile devices and which have only CI/API evidence.

**Output:** evidence-based current-state map. No production migration is implied.

## Priority 1 — Canonical business and product foundations

Investigate:

- Whether BusinessProfile should remain owner-bound or become a profile of a first-class Business entity.
- How multiple people could be authorized to act for one business, if this is needed.
- How one BusinessProduct maps to public listings, variants, showroom presentation, supplier offers and wholesale offers.
- How units, currencies, prices, availability and stock are represented consistently.
- How legacy products can be linked safely without guessing identity.

**Desired result:** a product and business ownership contract that prevents duplicate truths. Start with a read-only mapping and reconciliation report; only then propose schema changes.

## Priority 2 — Reliable operational commerce

Deepen the existing sales and stock workflow before introducing a complete ERP.

Investigate:

- Stock movement as the authoritative ledger versus cached on-hand balances.
- Idempotency and concurrent sale/stock mutation tests.
- Public availability synchronization and stale-data handling.
- Cost coverage, margin calculation and currency precision.
- Returns, corrections and voids.
- What evidence can independently confirm a sale, payment or delivery.
- Which order and fulfilment states merchants actually need.

**Desired result:** a merchant can trust product availability, recorded sales and stock history. Avoid claiming payment processing or full accounting.

## Priority 3 — Continuity from enquiry to repeat trade

Investigate:

- Whether all enquiry channels map into the same canonical buyer request and conversation.
- Follow-up consent and contact permissions.
- How a sale links to one or more enquiries or an order reference.
- Buyer confirmation, disputes and corrections.
- Repeat-purchase aggregates and retention-safe buyer preferences.
- Whether wholesale conversations and retail conversations share appropriate infrastructure without mixing permissions.

**Desired result:** one traceable commercial relationship without duplicated inboxes or invented conversion metrics.

## Priority 4 — Buyer intelligence and merchant intelligence

First connect existing signals:

- Saved products and searches.
- Shop follows.
- Explicit category interests.
- Search and zero-result demand.
- Listing/shop views and contact actions.
- Enquiry and sale outcomes.
- Location and product/service availability.

Then specify recommendation surfaces, exposure measurement, fairness, explanations, privacy, retention and controls.

Do not jump to a large event platform or machine-learning deployment. Begin with clear data contracts and deterministic logic where it is sufficient.

**Desired result:** buyers get more relevant discovery; merchants get actionable demand information; both can correct inaccurate or unwanted recommendations.

## Priority 5 — Shared trust, media and operations

Establish:

- Consistent media upload/moderation/publication lifecycle.
- Merchant verification based on evidence, not a placeholder boolean.
- Security-sensitive audit coverage and policy/version provenance.
- Reporter identity retention limits.
- Production backup, restore and deletion tests.
- Integration health and scheduled-job observability.

**Desired result:** every channel uses the same ownership, safety and operational guarantees.

## What should wait

Until the foundations are proven, do not prioritize:

- A new public social network or complex stories/reposting ecosystem.
- A large set of AI modules.
- A separate buyer event platform.
- Full accounting, escrow or delivery dispatch.
- Multi-branch ERP-like administration without clear demand.
- More notification types before buyer relevance and delivery preferences are connected.

## Decision gates for each workstream

Before starting a substantial change, answer:

1. What real business/buyer problem has been observed?
2. Which existing system owns the underlying record?
3. What exact workflow fails or is incomplete?
4. What can be reused rather than duplicated?
5. What data migration and privacy/security risks exist?
6. How will success be measured?
7. How will it be tested, rolled back and verified in production?

## Recommended sequence

Start with a read-only business/product/stock reconciliation audit. It has the highest potential to improve catalogue truth, merchant operations, discovery and wholesale simultaneously. Do not begin by adding a new UI surface.
