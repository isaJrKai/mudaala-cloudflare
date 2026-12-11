# Mudaala, as Mudaala — Deepening Map

**Review date:** 11 December 2026  
**Purpose:** A broad capability map derived from Mudaala's Constitution, Vision, current code and production evidence. It is not a new product category, a fixed feature roadmap or permission to bypass release gates.

## 1. Mudaala should not inherit another company's identity

Mudaala is a living commerce connection network rooted in real people, businesses, products, services, places, needs, supply and relationships.

Its work is to make those connections easier to discover, understand, choose, coordinate and learn from—while preserving the agency of buyers and merchants.

A product listing, service appointment, supplier quotation, walk-in sale, QR scan, repeat-customer relationship and request for unavailable stock can all belong to Mudaala's world. They are different facts and workflows, but they can form one connected system.

The governing references remain the [Product Constitution](../../product/MUDAALA_PRODUCT_CONSTITUTION.md), [Commerce Discovery Network vision](../../vision/MUDAALA_COMMERCE_DISCOVERY_NETWORK.md) and [Platform Operating Principles](../../product/MUDAALA_PLATFORM_OPERATING_PRINCIPLES.md). This map does not replace them.

**The question is not “Which kind of app should Mudaala become?” It is “What becomes possible when genuine commercial intent and genuine ability to serve one another can find each other, act with confidence and build continuity?”**

## 2. Think in relationships, not modules

Mudaala connects:

- **People ↔ businesses:** who is acting, for which business, with what authority?
- **Businesses ↔ capabilities:** what does this business do—retail, supply, services, purchasing or more?
- **Businesses ↔ offerings:** what can they provide, to whom, where, in what form and under what conditions?
- **People ↔ needs:** what is someone trying to find, solve, buy, sell, source, arrange or learn?
- **Needs ↔ supply:** what is an exact match, alternative, partial match or genuine gap?
- **Parties ↔ agreements:** what have they requested, discussed, quoted, accepted or reserved?
- **Agreements ↔ outcomes:** what was supplied, received, completed, paid, returned or disputed?
- **Outcomes ↔ understanding:** what evidence should improve future discovery without exposing private relationships?

This is not a mandatory funnel. A buyer may arrive through Browse, a QR code, referral, showroom or messaging channel. A merchant may record a walk-in sale and later replenish from a supplier. A service request may become a quote and job without ever becoming stock.

## 3. The fields Mudaala can deepen

Status reflects inspected code/documentation, not proof of complete real-world use.

| Field | Current foundation | What deeper capability must answer |
|---|---|---|
| **People, businesses and authority** | Person-centric ownership; one unique BusinessProfile per User. A Business/BusinessMembership migration plan exists, not in the inspected schema. | Shared phones, staff roles, branches, multiple businesses, supplier/retailer roles, recovery and least-privilege access—without breaking existing owners or requiring shoppers to register. |
| **Business capabilities** | Retail, wholesale and service concepts are documented in separate places. | Let one business offer several kinds of value without becoming separate accounts or mixing unlike workflows. |
| **Products and offerings** | Listing, ListingVariant, ShowroomItem, BusinessProduct, SupplierCatalogueItem and wholesale offer records have distinct roles. Service-provider specification exists; ServiceOffering/ServiceRequest models were not found. | Represent products, services, capacity, private supply, requests, made-to-order, repair, rental and quotation in forms appropriate to their real lifecycle. |
| **Commercial truth** | Taxonomy, units and attributes exist; some attributes remain legacy JSON. Draft PR #506 proposes typed attributes, price tiers, merchandising grammars and image roles. | Unit, pack, variant, price basis, currency, MOQ, price validity, source/provenance and availability freshness must keep the same meaning across channels and historical records. |
| **Intent and discovery** | Browse, deterministic search, synonyms, price intent, filters and explainable ranking exist. | Understand local language/code-switching, images, ambiguous needs, exact vs alternative matches, geography, price constraints and no-result recovery. |
| **Connection and communication** | Enquiry and Conversation infrastructure exists; product/wholesale conversations are being unified. Web and Telegram paths exist; WhatsApp assistant is not live. | Preserve context across channels, respect consent, prevent spam/duplicates, support quotations and make the next action clear. A view or shortlist is not a lead. |
| **Agreement and outcomes** | Seller-recorded Sale/SaleItem, stock movements, buyer confirmation and enquiry attribution exist. No universal checkout/payment/fulfilment lifecycle is established. | Separate enquiry, quote, reservation, agreement, payment, dispatch, receipt, service completion, return and dispute. Record only evidence-backed state changes. |
| **Merchant operations** | Sales & stock and Business Insights exist; backend ledger is stronger than physical-phone acceptance evidence. | Daily stock, corrections, sales, purchases, expenses, staff, service jobs, exports and offline reconciliation should reduce work, not add bookkeeping overhead. |
| **Supplier and trade relationships** | Wholesale programmes, private catalogue, applications, partnerships and conversations exist. Production snapshot had no active trade cycle. | Prove a real supplier–retailer replenishment journey, including pack increments, terms, availability, partial supply, receipt and exceptions. |
| **Trust and safety** | Reports, moderation, appeals, policy violations and audit foundations exist. No Review/ShopReview model was found. General business/phone verification is not established. | Evidence-based identity, product accuracy, media provenance, service outcomes, review eligibility, appeals and abuse response. Popularity cannot buy trust. |
| **Distribution and access** | Website, shop/product links, showroom, QR/NFC and Telegram exist at different maturity levels. WhatsApp activation remains gated. | Low-data use, shared devices, language/accessibility, physical discovery, channel permissions, identity linking and continuity across entry points. |
| **Intelligence and automation** | Deterministic ranking, Growth Coach, growth events and Hermes/intelligence architecture exist. Deeper intelligence work remains draft/open; PostHog had no current events in the last audit. | Learn from reliable evidence, distinguish suggestion from action, give users correction, protect memory/privacy, measure cost and keep agents within explicit authority. |
| **Economics and governance** | Monetisation and trust principles are documented; willingness-to-pay and cost per useful connection need field evidence. | Who receives value, who pays, what rules are fair, who handles disputes, what data must never be sold, and how Mudaala can sustain service without weakening trust. |

## 4. What “deeper” means in practice

A capability is deeper when:

- the same business and offering remain coherent across every permitted channel;
- buyer intent can be understood without exposing private exploration;
- merchants can correct information Mudaala presents about them;
- agreements and outcomes are distinguishable from messages and assumptions;
- uncertainty is visible rather than disguised as certainty;
- trust is explainable, challengeable and correctable;
- the experience works on ordinary devices and real connectivity;
- automation reduces effort and remains reversible;
- the platform can recover from mistakes and incidents;
- each connection becomes more useful without duplicate records, noisy alerts or unnecessary work.

## 5. How to use this map

Do not turn the fields into twelve parallel projects. Choose one current slice by dependency and evidence:

**Protect** identity, tenant boundaries, media, reliability and recovery.  
**Prove** real merchant and buyer journeys, including non-users and physical-phone use.  
**Connect** offering truth → intent → discovery → conversation → agreement → outcome → learning.  
**Extend** the domain where observed need justifies it—services, supplier trade, offline use, delivery, reviews, finance, channels or intelligence.  
**Learn** with honest measures and preserve the ability to change direction.

One implementation slice should be active at a time. A safety issue or new field evidence may change the sequence.

The [Merchant Operations Audit](./09-merchant-operations-contract-audit.md), [Eclectic Commerce Models](./10-eclectic-commerce-models.md), [Uganda Merchant Reality](./11-uganda-merchant-reality.md) and [Evidence Quality Ledger](./12-evidence-quality-and-open-questions.md) contain supporting detail.

**Mudaala does not need to become more like something else. It needs to become more completely itself.**
