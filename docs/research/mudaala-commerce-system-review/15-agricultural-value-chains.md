# Mudaala and Agricultural Value Chains

**Research date:** 11 December 2026 | **Geography:** Uganda, with international evidence labelled | **Status:** Desk research, not an implementation specification.

## Why this domain matters

Agriculture exposes the limits of commerce systems that begin at a listing or checkout. Goods may be sold before they exist as finished stock. They pass through producers, groups, aggregators, processors, carriers, wholesalers, retailers and institutional buyers. Quantity, quality, ownership, custody, location, timing and payment can change independently.

Mudaala must understand the commercial life of goods and relationships around them. Agriculture tests capabilities that may also apply to manufacturing, construction, hospitality, distribution and services.

## Actors and roles

A value chain may involve input providers; farmers, estates, livestock keepers and fishers; producer groups/cooperatives; collectors and aggregators; bulking centres; handlers/carriers; processors; wholesalers/distributors; retailers, restaurants and institutions; exporters and public buyers; and enabling institutions such as extension services, laboratories, certifiers, lenders, insurers and regulators.

These are roles, not fixed entity types. One business may perform several roles. Model capabilities, membership, authority and relationships without forcing an actor into one permanent category.

## The operating disciplines

### Production and expected supply
Production includes plans, inputs, cycles, labour, uncertainty, expected dates and actual outcomes. Relevant facts include commodity, variety/breed, plot/facility, input use, planned output, estimated harvest, actual harvest and losses.

**Expected production is not available inventory.** Forecasts need source, date, assumptions, confidence and revision history. Estimated harvest must not silently become confirmed stock.

### Aggregation and collective marketing
Aggregation combines contributions into useful volume and consistency. It is an operating process, not a supplier directory. Records should identify contributor, commodity/lot, quantity/unit, receiving place/time, weighing method, operator, grade, acceptance, deductions/loss, combined-lot membership, buyer, sale terms and contributor allocation.

Group governance must answer who can commit stock, approve prices, accept buyers, deduct costs, distribute proceeds and resolve disputes. Group participation must not imply opaque control of members' goods or money.

### Quality and post-harvest handling
Quality depends on commodity, buyer, intended use, processing and market. Record named grade/specification, sampling method, measures (e.g. moisture or ripeness), inspector, date, accepted/conditional/rejected outcome, packaging and evidence. A grade is an assessment against a named standard or buyer requirement, not an unsupported badge. Preserve assessor, criteria and buyer acceptance separately.

### Storage, ownership and inventory
Stock may be at a farm store, bulking centre, warehouse, silo, cold room, shop or vehicle. Ownership may change without location changing; location may change without ownership changing. Distinguish location/custodian, owner or entitled party, on-hand/reserved/available/damaged/quarantined/in-transit quantity, unit/conversion, lot/batch, storage conditions, receipt, transfer, issue, adjustment, loss and reconciliation.

A movement is not automatically a sale. A warehouse receipt is not automatically proof of title. A store transfer is not an ownership transfer.

### Procurement and commitments
A buyer can request goods before stock exists. A response may be estimated, conditional, partial or confirmed. Negotiation may change price, grade, quantity, delivery, packaging and payment terms.

Keep distinct: demand requirement; supplier offer; negotiation/revision; accepted commitment; purchase instruction; delivery schedule; goods receipt/inspection; supplier invoice/payable; payment/settlement evidence; dispute, rejection or short delivery.

A request is not an order; an offer is not acceptance; a commitment is not delivery; delivery is not acceptance; an invoice is not payment.

### Transport and fulfilment
Transport may be arranged by buyer, seller, aggregator, broker or carrier. Record carrier, vehicle, route, dispatch, loading, quantity/condition handed over, custody, arrival, unloading, proof of delivery, shortages, damage, delay and costs. Custody, ownership and payment are separate.

### Finance and risk
The cash cycle may span production, aggregation, storage, transport, sale and collection. Practices include cash, mobile money, bank transfers, advances, delayed settlement, seasonal finance, informal credit, group contributions and obligations.

Distinguish revenue/expense, receivables/payables, deposits/advances, credit terms, input finance, member distributions, handling/transport/storage costs, losses, claims, deductions and disputed balances. Agreement, invoice, payment instruction, money movement and settlement are different facts. User-entered confirmation is not independent payment verification.

## Uganda evidence

**Aggregation:** WFP's Uganda 2025 Annual Country Report says 76,609 smallholder farmers (63% women) engaged in aggregation, business-skills and post-harvest activities; it reports 68 Farmer Organisations, 4,419 micro and small enterprises, and 13,131 metric tonnes aggregated, generating USD 5.9 million. Programme results, not a national census. [WFP report](https://wfp.tind.io/nanna/record/131919/files/ELR%204138.pdf?registerDownload=1&version=1&withMetadata=0&withWatermark=0).

**Digital matching:** The Kudu evaluation covered 110 Ugandan sub-counties and 236 trading centres. It increased trade flows and reduced price variation, especially between nearby markets. Use concentrated among traders and larger farmers; smaller farmers and distant markets were harder to connect. Average trader profits fell, while farmer revenue gains were concentrated in surplus areas. [J-PAL evaluation](https://www.povertyactionlab.org/evaluation/building-market-linkages-smallholder-farmers-through-digital-marketplace-uganda) · [ATAI study](https://www.atai-research.org/building-a-digital-marketplace-for-agriculture-in-uganda/) · [Research paper](https://economics.yale.edu/sites/default/files/2024-12/Kudu_paper.pdf).

**Intermediary finance:** A 2025 *Food Policy* study of firms in Uganda and Bangladesh reports intermediaries overwhelmingly use cash; account access varies by value-chain segment and risk management is often weak. Cross-country evidence, not Uganda-only. [Study](https://www.sciencedirect.com/science/article/pii/S0306919225000429).

**National strategy:** FAO reports Uganda's National Agricultural Marketing Strategy for 2025/26–2029/30 launched in December 2026. It covers market infrastructure, quality, value addition, trade facilitation, market information and coordination, across coffee, pork, fish, poultry, food crops, dairy and horticulture. [FAO account](https://www.fao.org/in-action/mafap/success-stories/from-parish-to-market--how-fao-supported-uganda-to-develop-an-agricultural-marketing-strategy-for-its-parish-development-model/en).

These sources describe different populations and evidence types; they are not one representative estimate of Uganda's agricultural economy.

## Capabilities revealed

Production planning; supply/demand planning; producer/group operations; aggregation; procurement; quality; lot traceability; warehousing/inventory; logistics; finance; market intelligence; and risk management. These are candidate capabilities, not separate-app commitments.

## Connected example: weekly restaurant procurement

A Kampala restaurant needs 200 kg of tomatoes weekly. It records quantity, grade, location and delivery window. Mudaala finds producers, groups, aggregators and wholesalers, distinguishing estimated harvest from confirmed stock. Suppliers offer quantity, grade, date, price and conditions. The restaurant negotiates and accepts a versioned commitment. An aggregator receives and weighs contributions, grades them, and records lot membership and contributor allocation. Goods are dispatched with carrier, custody, condition and handover evidence. The restaurant records accepted and rejected quantities separately. Finance records invoice, advance, payment evidence, deductions and balance. Management sees actual purchase, transport, handling, wastage and sales outcomes. A later order reuses the relationship without treating claims as verified performance.

This joins demand, discovery, sales, procurement, supply, aggregation, quality, inventory, logistics, finance and management.

## Shared foundations and domain-specific meaning

**Reusable:** party, organisation, role, membership, authority, offer, request, negotiation, agreement, commitment, quantity, unit, price, location, custody, ownership, inventory, movement, quality assessment, invoice, receivable, payable, payment, evidence and event history.

**Agriculture-specific:** crop, variety, season, planting, harvest, livestock, breed, herd, veterinary care, catch, aquaculture, perishability, moisture, ripeness, farm plot and post-harvest handling.

A shared label does not prove shared semantics. Use common foundations with typed domain extensions.

## Knowledge and AI implications

Future knowledge items should have stable identifiers, names/aliases, definitions, scope, actor roles, typed relationships, lifecycle, rules, units, provenance, version, evidence, confidence, permissions, examples and outcomes.

AI must distinguish observed fact, user assertion, estimate, external source, calculation, inference and generated suggestion. It should cite evidence, disclose uncertainty and respect tenant/privacy boundaries. It may assist with demand interpretation, offer comparison, missing-evidence detection and forecasts. It must not invent stock, accept contracts, move money, change ownership or certify quality. Consequential actions require authorised human approval and durable evidence.

## Risks and field questions

Risks: estimated harvest shown as stock; unit errors; double-counted lots; ownership confused with custody; opaque group deductions; seller grade presented as certification; invoice confused with payment; digital exclusion; privacy leakage; intermediary erasure; AI forecasts treated as truth.

Fieldwork must establish how contributions, weights, deductions and units are recorded; who grades produce and what evidence buyers accept; when ownership transfers; how advances and partial payments work; who pays transport and rejection costs; which channels actors use; what makes groups trustworthy; and which records small operators will maintain. Validate by commodity, region, actor size, gender, formality and channel.

## Next research

Construction and project businesses are the next useful test: quotations, bills of quantities, materials, labour, equipment, contracts, milestones, variations and progress payments. Then examine manufacturing, hospitality and logistics. Reconcile concepts across domains before proposing canonical schemas.

**Architecture principle:** model each real commercial event accurately once, then let multiple Mudaala systems use that shared fact. Preserve intention, commitment, action and evidenced outcome as distinct facts.

**Limitations:** Desk research does not replace commodity-level interviews, current standards verification, legal review or direct workflow observation.
