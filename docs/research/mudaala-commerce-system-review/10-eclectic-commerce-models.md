# Eclectic Research Landscape — Commerce Models and Their Trade-offs

**Research cut-off:** 11 December 2026  
**Purpose:** Compare different operating models that are often all called e-commerce. This is a landscape review, not a choice of Mudaala's final business model.

## 1. The category error to avoid

A product discovery service, a merchant POS, a managed marketplace, a wholesale distributor and a food-producer hub do not solve the same problem. They have different owners of inventory, customer relationships, payments, fulfilment, disputes and working capital. Comparing their feature lists without comparing those responsibilities leads to false lessons.

## 2. Operating-model map

| Model | What the platform does | Who usually holds stock / fulfils | Common revenue logic | Main operating risk |
|---|---|---|---|---|
| **Local discovery / classifieds** | Makes independent sellers and offers searchable; connects buyer to seller | Seller | Promoted placement, subscriptions, advertising or lead services | Stale offers, trust, weak conversion attribution, cold-start exposure |
| **Managed marketplace** | Sets seller rules, checkout, payment/settlement, returns and sometimes fulfilment | Seller or platform/3PL depending on model | Category commissions, processing, fulfilment and advertising fees | Service operations, returns, fraud, logistics coverage and fee burden |
| **Merchant software / POS / ERP** | Helps one business record sales, inventory, customers, expenses and accounts | Merchant | Monthly/annual subscription, modules, training and integrations | Onboarding, habit formation, offline consistency, support and data migration |
| **B2B distribution network** | Connects manufacturers, distributors and retailers; may add procurement, delivery and credit | Distributor, hub or platform depending on model | Trade margin, rebates, logistics, software or finance income | Thin margins, working capital, price wars, credit losses and route density |
| **Producer / food hub** | Aggregates independent producers into a scheduled shop or order cycle | Producers; hub coordinates | Coordinator fees, service fees or member contributions | Seasonal supply, packing, coordination, spoilage and fulfilment reliability |
| **Conversational / social commerce** | Helps a seller turn WhatsApp/Instagram/social messages into orders and follow-up | Seller | SaaS subscription, automation fee, sometimes transaction fee | Fragmented channels, consent, message overload, attribution and platform dependency |
| **Platform cooperative / community marketplace** | Provides shared digital infrastructure with member or community governance | Members/sellers | Membership, service fees or shared surplus | Governance cost, slow decisions, participation and capital formation |
| **Payments infrastructure** | Moves money and confirms status across providers and merchants | Licensed financial institutions / PSPs | Transaction and service fees | Regulation, interoperability, fraud, settlement and API access |

## 3. What the comparisons reveal

### A. Discovery-first marketplace: Jiji versus Jumia

Jiji's documented buyer journey is search, contact the seller, negotiate/arrange collection or delivery, then pay directly. It advises buyers not to pay before seeing the item. This keeps fulfilment and much of the transaction responsibility with buyer and seller. Jiji separately sells promoted visibility (TOP placement, boosts, Similar Ads and pay-per-click Pro Sales). This is closer to classifieds/lead generation than a managed order marketplace.

Source: [Jiji Uganda — how to buy safely](https://jiji.ug/how-to-buy) and [Jiji advertising options](https://jiji.ug/advertising).

Jumia is different. Its Uganda VendorHub materials describe seller verification, category commissions and shipping/processing fees, weekly payouts, drop-off options and Jumia Express fulfilment. In its 2025 filing, Jumia says third-party sellers account for most marketplace goods and it uses warehouses, pickup/drop-off stations and third-party logistics partners. This brings more buyer assurance and service control, but also more operational responsibility and fees.

Sources: [Jumia VendorHub Uganda](https://vendorhub.jumia.ug/), [Jumia 2025 Form 20-F](https://www.sec.gov/Archives/edgar/data/1756708/000175670826000018/jmia-20251231.htm).

**Research distinction:** a discovery marketplace should not be judged as a failed Jumia because it does not own checkout or delivery. But it still needs clear seller identity, accurate availability, safe contact paths, reporting and dispute boundaries.

### B. Merchant software is a real local category

Ugandan vendors publicly advertise focused retail software at low monthly prices:
- Maduuka lists Free, UGX 10,000 Basic and UGX 30,000 Standard plans, with higher industry plans. It advertises POS, inventory and double-entry books.
- Tatrol advertises Starter at UGX 10,000/month and Pro at UGX 25,000/month, including offline sales, stock, cashbook, customer credit and (Pro) alerts/WhatsApp.
- Kwisty advertises UGX 10,000 Starter, UGX 30,000 Business and UGX 90,000 Business Plus, with inventory, sales, catalogues, credit and supplier tools across plans.

These are current vendor-published prices and feature claims, not independently audited adoption, reliability or customer outcomes.

Sources: [Maduuka pricing](https://maduuka.com/en/pricing/), [Tatrol POS](https://www.tatrol.com/pos), [Kwisty pricing](https://kwisty.ug/pricing).

**Research distinction:** a merchant OS competes for the trader's daily record-keeping habit; a discovery marketplace competes for buyer attention and seller demand. Some tools combine a public catalogue with POS, but one capability does not prove the other works.

### C. Offline-first is a data-integrity design, not just cached screens

Maduuka's public offline-POS description is unusually specific: offline sales and customer/expense data wait locally; the phone uses temporary references; the server issues official invoice numbers and posts stock/cash/ledger only after reconnecting and validating. If two cashiers sell the last item offline, it surfaces a conflict for a manager rather than silently accepting an inconsistent balance. Refunds require online approval; mobile money/card payments need connectivity.

Source: [Maduuka offline POS design](https://maduuka.com/en/offline-pos-app/).

This is a vendor-described implementation, not an independent performance audit. It nevertheless illustrates a key systems pattern: **capture locally, reconcile centrally, preserve conflicts explicitly**. Offline operation without idempotency, conflict reporting and server authority can make inventory less trustworthy, not more.

### D. B2B distribution: RejaReja and OmniRetail are contrasting cases

MarketForce shut down RejaReja in April 2024. Its co-founder cited razor-thin FMCG margins, price sensitivity, price wars and a capital-intensive model. This is evidence about that company's model and experience, not proof that every B2B network is unviable.

Sources: [TechCabal on RejaReja closure](https://techcabal.com/2024/04/17/marketforce-shuts-down-rejareja/), [TechCrunch coverage](https://techcrunch.com/2024/04/19/marketforce-winds-down-its-b2b-e-commerce-arm/).

OmniRetail's management and investor reporting presents a different path: partner distributors and manufacturers, use third-party warehouses/logistics, secure rebates/incentives and add value-chain software and finance. TechCrunch reported the company saying it was profitable in 2024 and described its asset-light partner network and margin sources. Those are company-reported claims in journalism, not audited evidence independently verifying every unit-economics claim.

Sources: [TechCrunch on OmniRetail's model](https://techcrunch.com/2024/03/14/what-african-b2b-e-commerce-startups-can-learn-from-omniretails-profitable-run/), [TechCrunch 2025 funding/profile](https://techcrunch.com/2025/04/28/omniretail-shakes-up-africas-b2b-e-commerce-market-with-20m-series-a/).

**What this contrast means:** geography, supplier rebates, partner density, working-capital structure, category margin and logistics ownership matter. Do not copy the surface feature “wholesale catalogue” without understanding who buys, stores, finances, delivers and carries bad debt.

### E. Food hubs use a different rhythm

Open Food Network's order-cycle documentation describes a hub opening a shop for a specified period, choosing which producers/products are offered, closing the cycle and coordinating batch packing/delivery. It contrasts perpetual one-by-one orders with periodic cycles that reduce production, packing and distribution overhead.

Source: [Open Food Network — order cycles for hubs](https://guide.openfoodnetwork.org/basic-features/shopfront/order-cycle/order-cycles-for-hubs).

This is relevant to farm produce, food suppliers, group collection and market-day logistics; it should not be generalised to every shop selling clothes, hardware or electronics.

### F. Conversational commerce sits beside discovery, not in place of all commerce

A 2025 study of 309 WhatsApp users in Sub-Saharan Africa reported associations between promotional exposure, perceived credibility and purchase intention. It measured survey responses and intention, not verified Uganda sales. A 2026 exploratory study interviewed 40 Kampala microentrepreneurs and found WhatsApp, Facebook and TikTok used for customer communication, marketing, referrals, information and opportunity discovery.

Sources: [SSA WhatsApp social-commerce study](https://doi.org/10.XXXX/placeholder) **[bibliographic details require verification before citation]**; [Ugandan microentrepreneur bricolage study](https://doi.org/10.1080/23311975.2026.2735129).

This supports treating chat/social channels as existing customer relationships and acquisition routes. It does not establish that moving all conversations into a platform improves sales or that an AI chatbot is a necessary layer.

### G. Cooperative and federated models offer another governance option

The OECD's 2023 review describes platform cooperatives as locally anchored, community-accountable structures and cites Open Food Network (operating across 18 countries) and CoopCycle. The point is not that Mudaala should become a cooperative. It is that platform ownership, data rights, fee setting and voice of participating sellers are design variables, not inevitable consequences of software architecture.

Source: [OECD — Empowering communities with platform cooperatives](https://www.oecd.org/en/publications/empowering-communities-with-platform-cooperatives_c2ddfc9f-en.html).

## 4. Monetisation models create different incentives

| Revenue source | What it rewards | Risk to manage |
|---|---|---|
| Seller subscription | Ongoing operational utility | Must prove recurring value; affordability and churn |
| Promoted listing / ad | Seller willingness to buy reach | Paid visibility must be labelled and not corrupt organic relevance |
| Commission / transaction fee | Completed platform-attributed trade | Requires trustworthy transaction definition and dispute/return rules |
| Supplier rebates / trade margin | Purchase volume and supplier relationship | Conflicts of interest, price opacity and working-capital dependence |
| SaaS + services | Software use, onboarding and support | High support costs for low-ARPU customers |
| Hub coordination fee | Order-cycle aggregation and fulfilment | Needs sufficient geographic/product density |

These options cannot be compared on headline revenue alone. Each requires a different denominator: paying sellers, active merchants, qualified buyer enquiries, completed platform-attributed orders, fulfilment cost, support time, or cash conversion cycle.

## 5. What the evidence does not settle

- Vendor pricing does not prove willingness to pay or active use.
- A founder's explanation of a shutdown is valuable first-hand evidence but is not an independent causal evaluation.
- A company-reported profitability claim is not equivalent to audited unit economics.
- Jumia's logistics/commission model and Jiji's classifieds model are not interchangeable benchmarks.
- Open Food Network order cycles make sense where seasonal supply and batch fulfilment exist; not all product categories share those constraints.
- Social-media engagement and stated purchase intention are not completed purchases.
- Platform-cooperative case studies do not answer whether merchants in one Ugandan market would participate in governance.

**No model is selected in this document.** Its purpose is to prevent false comparisons and reveal which responsibilities and costs come with each model.
