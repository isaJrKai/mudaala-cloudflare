# Eclectic Research Landscape — Commerce Models and Trade-offs

**Research cut-off:** 11 December 2026  
**Purpose:** Compare operating models often called “e-commerce”. This is not a choice of Mudaala's final model.

## 1. The category error

Discovery, merchant POS, managed marketplaces, wholesale distribution and producer hubs allocate stock, customer relationships, payments, fulfilment, disputes and working capital differently. Comparing feature lists without responsibilities produces false lessons.

## 2. Operating-model map

| Model | Main job | Stock / fulfilment | Common revenue | Main risk |
|---|---|---|---|---|
| Local discovery / classifieds | Make local offers searchable; connect buyer and seller | Seller | Promoted placement, subscription, ads, leads | Stale offers, trust, cold start, attribution |
| Managed marketplace | Govern sellers, checkout, settlement, returns, sometimes delivery | Seller or platform/3PL | Commission, shipping, fulfilment, ads | Operations, returns, fraud, coverage, fees |
| Merchant software / POS / ERP | Record sales, stock, customers, expenses and books | Merchant | Subscription, modules, training | Adoption, onboarding, support, offline integrity |
| B2B distribution network | Coordinate manufacturers, distributors, retailers; sometimes delivery/credit | Distributor, hub or platform | Trade margin, rebates, logistics, finance | Thin margins, capital, price wars, credit, route density |
| Producer / food hub | Aggregate producers into scheduled order cycles | Producers; hub coordinates | Coordinator/service fees | Seasonal supply, packing, spoilage |
| Conversational / social commerce | Turn chats into customer follow-up and orders | Seller | SaaS, automation, transaction fee | Channel fragmentation, consent, attribution |
| Platform cooperative | Shared infrastructure with member/community governance | Members/sellers | Membership, service fees, shared surplus | Governance cost, participation, capital |
| Payment infrastructure | Move money and confirm payment state | Licensed institutions | Transaction/service fees | Licensing, interoperability, fraud, APIs |

## 3. Comparisons and evidence

### A. Discovery classifieds versus managed marketplaces

Jiji's Uganda buyer journey is search, contact, negotiate/arrange collection or delivery, then pay. It advises not paying before seeing the item and sells promoted visibility (TOP placement, boosts and pay-per-click Pro Sales). This is closer to classifieds/lead generation than managed fulfilment.

Sources: [Jiji — how to buy safely](https://jiji.ug/how-to-buy), [Jiji advertising](https://jiji.ug/advertising).

Jumia's Uganda VendorHub describes seller verification, category commissions, shipping/processing fees, weekly payouts, drop-off and Jumia Express fulfilment. Its 2025 filing describes a third-party seller marketplace supported by warehouses, pickup/drop-off stations and third-party logistics.

Sources: [Jumia VendorHub Uganda](https://vendorhub.jumia.ug/), [Jumia 2025 Form 20-F](https://www.sec.gov/Archives/edgar/data/1756708/000175670826000018/jmia-20251231.htm).

**Distinction:** a discovery platform is not a failed Jumia because it does not own checkout or delivery. It still needs truthful offers, safe contact paths and clear dispute boundaries.

### B. Merchant software is an established local category

Ugandan vendors advertise retail software at modest monthly prices: Maduuka Free/UGX 10,000 Basic/UGX 30,000 Standard; Tatrol UGX 10,000 Starter/UGX 25,000 Pro; Kwisty UGX 10,000 Starter/UGX 30,000 Business/UGX 90,000 Business Plus. Advertised combinations include POS, stock, cashbook/accounting, customer credit, catalogues, WhatsApp and supplier tools. These are vendor claims, not independently audited adoption or outcomes.

Sources: [Maduuka pricing](https://maduuka.com/en/pricing/), [Tatrol POS](https://www.tatrol.com/pos), [Kwisty pricing](https://kwisty.ug/pricing).

A merchant OS competes for the trader's daily record-keeping habit; discovery competes for buyer demand and seller reach. A public catalogue does not prove that a POS workflow is trusted, or vice versa.

### C. Offline-first is a data-integrity design

Maduuka's public Android design stores sales locally during outages; official invoice numbers and stock/ledger postings wait until server revalidation on reconnect. Conflicting last-unit sales are surfaced for manager review. Refunds need online approval; mobile-money/card payments require connectivity.

Source: [Maduuka offline POS](https://maduuka.com/en/offline-pos-app/).

This is the vendor's description, not an independent audit. It illustrates a useful pattern: capture locally, reconcile centrally, expose conflicts. Offline operation without idempotency and server authority can make stock less trustworthy.

### D. B2B distribution: RejaReja and OmniRetail differ

MarketForce shut down RejaReja in April 2024. Its co-founder cited thin FMCG margins, price wars and a capital-intensive model. This is evidence about that company's experience, not proof every B2B model fails.

Sources: [TechCabal on RejaReja](https://techcabal.com/2024/04/17/marketforce-shuts-down-rejareja/), [TechCrunch](https://techcrunch.com/2024/04/19/marketforce-winds-down-its-b2b-e-commerce-arm/).

OmniRetail presents a different model using distributor/manufacturer partnerships, third-party logistics, rebates/incentives, software and finance. TechCrunch reported management's claim of profitability in 2024 and described its partner network. This is company-reported information, not independent audit of unit economics.

Sources: [TechCrunch on OmniRetail](https://techcrunch.com/2024/03/14/what-african-b2b-e-commerce-startups-can-learn-from-omniretails-profitable-run/), [TechCrunch 2025 profile](https://techcrunch.com/2025/04/28/omniretail-shakes-up-africas-b2b-e-commerce-market-with-20m-series-a/).

Geography, supplier rebates, partner density, working capital, category margin and fulfilment ownership matter. Do not copy a “wholesale catalogue” without understanding who buys, stores, finances, delivers and carries bad debt.

### E. Food hubs use a different rhythm

Open Food Network describes order cycles: a hub opens a shop for a period, selects producer products, closes orders and coordinates batch packing/delivery. It contrasts this with perpetual one-by-one orders.

Source: [Open Food Network — order cycles](https://guide.openfoodnetwork.org/basic-features/shopfront/order-cycle/order-cycles-for-hubs).

This fits produce, food suppliers, group collection and market-day logistics; it is not universal for clothes, hardware or electronics.

### F. Conversational commerce sits beside discovery

A 2026 exploratory study interviewed 40 Kampala microentrepreneurs and found WhatsApp, Facebook and TikTok used for communication, marketing, referrals and opportunity discovery. The purposive sample is not a prevalence estimate and does not show social activity becoming completed sales.

Source: [Ugandan microentrepreneur bricolage study](https://doi.org/10.1080/23311975.2026.2735129).

This supports treating chat/social channels as existing customer relationships. It does not prove that moving all conversations into a platform increases sales or that an AI chatbot is necessary.

### G. Cooperative and federated governance is another option

The OECD's 2023 review describes platform cooperatives as locally anchored and community-accountable, citing Open Food Network and CoopCycle. This does not mean Mudaala should become a cooperative; ownership, data rights, fee-setting and seller voice are governance choices.

Source: [OECD — Empowering communities with platform cooperatives](https://www.oecd.org/en/publications/empowering-communities-with-platform-cooperatives_c2ddfc9f-en.html).

## 4. Monetisation changes incentives

| Revenue source | What it rewards | Risk |
|---|---|---|
| Seller subscription | Recurring utility | Must prove value; affordability/churn |
| Promoted placement / ads | Seller willingness to buy reach | Label ads; protect organic relevance |
| Commission | Platform-attributed completed trade | Needs order/return/dispute definitions |
| Supplier rebates / margin | Purchase volume/relationship | Conflict and price opacity |
| SaaS + services | Software use, onboarding, support | Support cost can exceed low subscription revenue |
| Hub fee | Aggregation and fulfilment | Requires product/geographic density |

Use appropriate denominators: paying sellers, active merchants, qualified enquiries, completed attributed orders, fulfilment cost, support time and cash-conversion cycle—not GMV alone.

## 5. Evidence limits

- Vendor pricing/features do not prove willingness to pay or use.
- Founder explanations of shutdowns are not causal evaluations.
- Company-reported profitability is not audited unit economics.
- Jumia's managed model and Jiji's classifieds model are not interchangeable.
- Order-cycle hubs fit periodic supply; not all categories share those conditions.
- Social-media engagement is not a completed purchase.
- Cooperative case studies do not establish local demand for shared governance.

**No model is selected in this document.** Its purpose is to prevent false comparisons and reveal each model's responsibilities and costs.
