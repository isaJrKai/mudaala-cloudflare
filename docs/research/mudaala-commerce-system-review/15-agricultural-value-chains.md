# Mudaala and Agricultural Value Chains

**Research series:** Mudaala Commerce System Review  
**Research domain:** Agriculture and food value chains  
**Research date:** 11 December 2026  
**Geographic emphasis:** Uganda, with transferable international patterns clearly distinguished  
**Status:** Domain research and architecture input — not an implementation specification or deployment authorization

## 1. Why this domain matters

Agriculture exposes a fundamental limitation in commerce systems that begin at the listing or checkout. A product may be sold long before it exists as finished stock; its source may be a producer, a group of producers, an aggregator, a processor or a wholesaler; and the final buyer may depend on several organisations, quality decisions, storage locations, transport arrangements and payment obligations.

Mudaala should therefore understand the commercial life of goods and the relationships around them, not merely display goods for sale.

This domain is a stress test for Mudaala's wider architecture. It reveals capabilities that also matter in manufacturing, construction, wholesale distribution, hospitality, retail and services. Agriculture-specific practices must remain distinguishable from reusable commercial concepts.

## 2. The value chain is a network of actors and transformations

A simplified path can include:

1. **Input providers:** seeds, seedlings, fertiliser, feed, veterinary products, tools, fuel, irrigation and other production inputs.
2. **Producers:** farmers, households, estates, livestock keepers, fishers and organised production groups.
3. **Producer organisations:** groups, cooperatives and associations that coordinate production, input access, bulking, quality, bargaining or collective sales.
4. **Collectors and aggregators:** people or firms assembling quantities from multiple producers or locations.
5. **Collection and bulking centres:** physical places where goods are received, identified, weighed, graded, stored and consolidated.
6. **Transport and handling providers:** carriers, loaders, brokers, cold-chain operators and other logistics actors.
7. **Processors and value-adders:** millers, packers, cleaners, sorters, slaughter facilities, dairies, roasters and manufacturers.
8. **Wholesalers and distributors:** businesses that buy, hold, finance, redistribute and sell goods to other businesses.
9. **Retailers and food-service businesses:** shops, market traders, restaurants, hotels, institutions and other buyers or resellers.
10. **Institutional and export buyers:** schools, hospitals, public procurement programmes, exporters and large off-takers.
11. **Consumers:** households and individuals purchasing for use or consumption.
12. **Enabling institutions:** extension services, laboratories, certifiers, financial institutions, insurers, regulators, market operators and development programmes.

These are roles, not necessarily separate legal entities. One person or business may perform several roles. A farmer may aggregate neighbours' produce; a trader may transport and store goods; a processor may also sell wholesale. Mudaala's model must allow multiple capabilities and relationships without forcing every actor into one permanent category.

## 3. The operating realities behind each stage

### 3.1 Production and expected supply

Production has plans, inputs, activities, biological or environmental uncertainty, expected dates and actual outcomes. Relevant records may include production cycle, plot or facility, commodity, variety or breed, input use, planned quantity, estimated harvest window, actual harvest, losses and responsible parties.

**Critical distinction:** expected production is not confirmed available inventory. Forecasts must carry their source, date, confidence, assumptions and revision history. A harvest estimate must never silently become an offer that promises stock.

Production-specific data can be sensitive. Land details, yields, input practices and farmer identities should only be collected when there is a clear purpose, lawful basis and user benefit.

### 3.2 Aggregation and collective marketing

Aggregation combines goods from different contributors so that a buyer can procure useful volume, quality and consistency. It is an operating process, not merely a supplier directory.

A defensible aggregation record should be able to answer:
- Who contributed which quantity, commodity, variety or lot?
- Where and when was it received?
- Who measured and accepted it?
- What weight, unit, grade and deductions were recorded?
- What was rejected, lost, damaged or retained?
- Which combined lot contains each contribution?
- Which buyer received the resulting lot?
- What amount is owed to each contributor, under which agreed rules?
- What evidence supports each allocation and payment?

Collective marketing introduces governance questions: who may commit group stock, approve a price, accept a buyer, deduct costs, distribute proceeds or resolve a dispute? A group must not become an opaque owner of member goods or money merely because it uses an aggregation workflow.

### 3.3 Quality, grading and post-harvest handling

Quality is contextual. Requirements differ by commodity, buyer, intended use, processing method and market. A universal numeric quality score would hide important distinctions.

Potential records include:
- Commodity-specific grade and specification.
- Moisture, size, ripeness, cleanliness or other relevant measures.
- Sampling method, sample size, inspector and time.
- Accepted, conditionally accepted, rejected or rework outcome.
- Packaging, labelling and handling requirements.
- Drying, cleaning, sorting, cooling and treatment events.
- Evidence such as inspection records, certificates, photos or test results.

A grade is an assessment under a named standard or buyer specification, not an unsupported claim of quality. Mudaala should preserve who assessed it, when, against which criteria, and whether the buyer accepted it.

### 3.4 Storage, warehousing and inventory

Agricultural stock may be stored in a farm store, bulking centre, warehouse, silo, cold room, shop or vehicle. Stock can change ownership without changing location, and location can change without ownership changing.

The system must distinguish:
- Physical location and custodian.
- Legal or beneficial owner, where known and relevant.
- Quantity on hand, reserved, available, damaged, quarantined or in transit.
- Unit of measure and conversion basis.
- Lot, batch, expiry or harvest identity where applicable.
- Storage conditions and relevant monitoring events.
- Receipts, transfers, issues, adjustments, losses and reconciliations.

A movement is not automatically a sale. A warehouse receipt is not automatically proof of ownership. A transfer between stores is not a transfer of title. These concepts must not be collapsed.

### 3.5 Procurement and commercial commitments

A buyer may publish a requirement before a supplier has stock. The supplier may offer an estimated quantity, a confirmed quantity or a partial quantity. Negotiation may change price, delivery windows, grade, packaging, payment terms and responsibility for transport.

The system should distinguish:
- Demand or purchase requirement.
- Supplier response or offer.
- Negotiation and revisions.
- Accepted quotation or purchase commitment.
- Purchase order or equivalent instruction.
- Delivery schedule and call-off.
- Goods receipt and inspection.
- Supplier invoice and payable.
- Payment and settlement evidence.
- Dispute, rejection, short delivery or variation.

A request is not an order; an offer is not acceptance; an accepted commitment is not delivery; a delivery is not necessarily accepted; an invoice is not payment.

### 3.6 Transport and fulfilment

Transport can be arranged by the buyer, seller, aggregator, broker or independent carrier. Responsibility may change at a named handover point. Perishable products may require temperature control, timed delivery, protective packaging or rapid inspection.

Useful records include route and stops, carrier and vehicle, dispatch, loading, quantity handed over, custody, condition, arrival, unloading, proof of delivery, shortages, damage, delays and costs. The system should preserve custody events separately from ownership and payment events.

### 3.7 Finance, working capital and risk

Agricultural value chains involve cash, mobile money, bank transfers, advances, credit, delayed settlement, seasonal finance, group contributions and supplier/customer obligations. The cash cycle may span production, aggregation, storage, transport, sale and final collection.

The finance model should distinguish:
- Revenue and expense recognition.
- Customer receivables and supplier payables.
- Deposits, advances and prepayments.
- Credit terms, due dates and repayments.
- Input financing and production loans.
- Group/member contributions and distributions.
- Transport, handling, storage and quality costs.
- Losses, claims, refunds, deductions and disputed balances.
- Payment instructions, payment attempts, confirmations and reconciliation.

A commercial agreement, invoice, payment instruction, money movement and settlement are different facts. Mudaala must not claim to have verified payment merely because a user entered a confirmation. It must not imply that it holds funds or provides credit unless separately authorised and operationally supported.

## 4. What Uganda evidence says — and what it does not say

### 4.1 Aggregation is already a substantial operating activity

The World Food Programme's Uganda 2025 Annual Country Report states that 76,609 smallholder farmers (63% women) engaged in aggregation, business-skills development and post-harvest handling activities. It reports 68 Farmer Organisations, 4,419 micro and small enterprises, and 13,131 metric tonnes of aggregated commodities generating USD 5.9 million in revenue. These are programme-reported results, not a census of all Ugandan agriculture or proof that every farmer needs a digital aggregation platform.  
Source: [WFP Uganda Annual Country Report 2025](https://wfp.tind.io/nanna/record/131919/files/ELR%204138.pdf?registerDownload=1&version=1&withMetadata=0&withWatermark=0).

### 4.2 Digital matching can improve trade, but access and distribution matter

The Kudu mobile agricultural marketplace evaluation covered 110 Ugandan sub-counties and 236 trading centres. The intervention increased trade flows and reduced price variation, especially between nearby markets. The evaluation also found that platform use was concentrated among traders and larger farmers; the smallest farmers and distant markets were harder to connect. Average trader profits fell, while farmer revenue gains were concentrated in surplus areas.  
Sources: [J-PAL evaluation](https://www.povertyactionlab.org/evaluation/building-market-linkages-smallholder-farmers-through-digital-marketplace-uganda), [ATAI study account](https://www.atai-research.org/building-a-digital-marketplace-for-agriculture-in-uganda/), [published research paper](https://economics.yale.edu/sites/default/files/2024-12/Kudu_paper.pdf).

**Design implication:** discovery and matching are valuable, but they do not automatically create equitable access. Human assistance, local agents, voice/SMS/WhatsApp-compatible workflows, group representation and low-friction onboarding may be necessary. Any intermediary incentives must be visible and governed.

### 4.3 Intermediaries are real businesses with their own financial needs

A 2025 *Food Policy* study of intermediary firms in Uganda and Bangladesh describes the financial activities of firms operating between farmgate and retail. It reports that intermediaries overwhelmingly use cash, while access to financial accounts varies by value-chain segment and risk management is often weak. The study is cross-country and should not be treated as a Uganda-only estimate.  
Source: [The unmet financial needs of intermediary firms within agri-food value chains in Uganda and Bangladesh](https://www.sciencedirect.com/science/article/pii/S0306919225000429).

**Design implication:** do not design finance only around a formal banked retailer. Cash records, partial payments, informal credit, counterparty obligations and reconciliation matter, while sensitive financial data still requires strict access controls.

### 4.4 National market strategy spans more than farm production

FAO reports that Uganda's National Agricultural Marketing Strategy for 2025/26–2029/30 was launched in December 2026. The strategy addresses market infrastructure, quality standards, value addition, trade facilitation, market information systems, institutional coordination and capacity development, with priority value chains including coffee, pork, fish, poultry, food crops, dairy livestock and horticulture.  
Source: [FAO — From parish to market](https://www.fao.org/in-action/mafap/success-stories/from-parish-to-market--how-fao-supported-uganda-to-develop-an-agricultural-marketing-strategy-for-its-parish-development-model/en).

**Design implication:** the domain must cover the journey from production to market, not just farmer profiles or a produce listing board.

## 5. Capabilities this domain reveals for Mudaala

The following are candidate capability areas. They are not a commitment to build every one as a standalone application or module.

| Capability | Responsibility |
|---|---|
| Production planning | Plans, cycles, inputs, expected outputs and actual harvest |
| Supply forecasting | Estimated future supply with provenance, date and confidence |
| Demand planning | Buyer needs, recurring requirements, seasonality and timing |
| Producer/group operations | Membership, contribution, authority and collective decisions |
| Aggregation | Receiving, weighing, grading, bulking and contributor allocation |
| Procurement | Supplier sourcing, quotations, purchase commitments and receipts |
| Quality and standards | Specifications, sampling, inspection, grading and acceptance |
| Lot and traceability | Origin, transformation, custody and destination history |
| Inventory and warehousing | Locations, quantities, conditions, reservations and movements |
| Logistics and fulfilment | Dispatch, transport, handover, delivery and exceptions |
| Finance and obligations | Costs, receivables, payables, advances, credit and reconciliation |
| Market intelligence | Prices, demand/supply patterns, seasonality and market access |
| Risk and resilience | Weather, spoilage, counterparty, operational and concentration risks |

## 6. A connected example: recurring restaurant procurement

A restaurant in Kampala requires 200 kg of tomatoes each week.

1. The restaurant creates a recurring demand requirement, specifying quantity, preferred grade, delivery location, delivery window and acceptable price range.
2. Mudaala identifies possible producers, farmer groups, aggregators and wholesalers. Results distinguish confirmed stock from estimated future harvest and unverified claims.
3. Potential suppliers respond with quantities, grades, dates, locations, prices and conditions. The restaurant compares and negotiates.
4. The parties accept a specific offer. The accepted terms become an immutable commercial commitment with revisions and authority recorded.
5. The supplier aggregates produce from contributors. Each receipt is weighed, graded and assigned to a lot; contribution and rejection records are preserved.
6. The lot is packed and dispatched. Custody, carrier, quantity, condition and handover are recorded.
7. The restaurant receives and inspects the goods. Accepted quantity, rejected quantity, reason and evidence are recorded separately.
8. Finance records the invoice, deposit or advance, payment evidence, deductions and outstanding balance. Payment confirmation is not inferred from delivery.
9. Management sees the margin and operating outcome using actual purchase, handling, transport, wastage and sales data.
10. The next procurement cycle can reuse the relationship and learn from actual fulfilment performance, while preserving the difference between a supplier's claim and independently evidenced performance.

This single journey connects demand, discovery, sales, procurement, supply, aggregation, quality, inventory, logistics, finance, management and relationship history.

## 7. Reusable concepts versus agriculture-specific concepts

### Reusable across Mudaala

- Actor, organisation, membership, role and authority.
- Offer, request, negotiation, agreement and commitment.
- Quantity, unit, measurement, price and currency.
- Location, custody, ownership and transfer.
- Inventory, reservation, movement and reconciliation.
- Quality specification, assessment, evidence and acceptance.
- Invoice, receivable, payable, payment and settlement.
- Schedule, task, exception, dispute and resolution.
- Provenance, event history, consent and audit trail.

### Domain-specific extensions

- Crop, variety, season, planting and harvest.
- Livestock, breed, herd, veterinary and animal health.
- Fisheries, catch, aquaculture and cold chain.
- Moisture, ripeness, perishability and commodity grading.
- Farm plot, production cycle and post-harvest handling.
- Agricultural group bulking and commodity-specific standards.

Do not force crop seasons, livestock health or food-grade requirements into generic fields that lose their meaning. Use shared foundations with domain-specific typed extensions.

## 8. Knowledge and AI readiness

This research should eventually inform a structured, governed knowledge foundation. It should not become an uncurated text dump or a single giant prompt.

For each domain concept, Mudaala should be able to maintain:

- **Canonical concept:** stable identifier, preferred name, aliases and precise definition.
- **Scope:** what the concept includes and explicitly excludes.
- **Actor roles:** who can create, own, observe, approve or act on it.
- **Relationships:** typed links to other concepts and records.
- **Lifecycle:** states, allowed transitions, preconditions and responsible actors.
- **Evidence:** source, author, timestamp, method, confidence and verification status.
- **Rules:** jurisdiction, commodity, business-type and version applicability.
- **Provenance:** where a fact came from and how it changed.
- **Permissions:** who may read, use, correct, export or train on the information.
- **Examples and counterexamples:** realistic cases that prevent ambiguous interpretation.
- **Operational outcomes:** what happened after a recommendation, agreement or action.

AI should distinguish observed fact, user assertion, estimate, external source, derived inference and model-generated suggestion. It should cite the records and evidence behind answers; disclose uncertainty; respect tenant and personal-data boundaries; and never convert a prediction into a verified fact.

A future AI layer may help interpret demand, compare offers, identify missing evidence, forecast supply, explain cash-flow exposure or recommend replenishment. It must not independently invent stock, accept contracts, move money, alter ownership or certify quality. Consequential actions require authorised human approval and durable evidence.

## 9. Risks and design constraints

1. **False availability:** estimated harvest shown as confirmed stock.
2. **Unit errors:** sacks, bags, bunches, crates and kilograms treated as interchangeable without an explicit conversion basis.
3. **Double counting:** the same lot counted at the farm, aggregation centre and warehouse as three separate quantities.
4. **Ownership confusion:** custody, storage and legal ownership collapsed into one field.
5. **Opaque deductions:** group fees, transport, grading, losses and commissions not visible to contributors.
6. **Quality overclaiming:** seller-entered grade displayed as independently certified.
7. **Payment ambiguity:** invoice, promise, payment instruction and received funds treated as equivalent.
8. **Unfair access:** digital matching benefits larger, connected or closer actors while excluding smaller producers.
9. **Privacy leakage:** farm, group, pricing, buyer and financial information exposed beyond its intended audience.
10. **Overbuilt workflows:** formal enterprise procurement imposed on small traders who need a simpler assisted workflow.
11. **Intermediary erasure:** assuming every intermediary is wasteful rather than recognising aggregation, risk, transport, working capital and local relationships as real services.
12. **Unsupported automation:** AI-generated forecasts or quality claims treated as ground truth.

## 10. Questions requiring field validation

- How do farmers, groups and aggregators currently record contributions, weights, deductions and distributions?
- Which units are used for each commodity and how are conversions negotiated?
- Who decides grade and what evidence do buyers accept?
- When does ownership transfer in common local trading arrangements?
- How common are advances, delayed payments, partial payments and informal credit by segment?
- Who pays for transport, loading, storage, packaging and rejected goods?
- Which market actors use phones, feature phones, smartphones, agents or paper records?
- What makes a group trustworthy to its members and buyers?
- Which records would small businesses actually maintain if the workflow were simple?
- What data should never be visible to competing buyers, suppliers or other group members?

Do not answer these questions by assuming one national practice. Validate by commodity, region, actor size, gender, formality and channel.

## 11. Architecture implications and next research

Agriculture demonstrates that Mudaala needs a connected model of **demand, supply, commitments, goods, custody, quality, money, evidence and relationships**. These are related but distinct facts.

Recommended next steps for the research programme:

1. Map the construction and project-based business domain, testing quotations, bills of quantities, materials, labour, equipment, contracts, milestones, variations and progress payments.
2. Research manufacturing and transformation, testing recipes/BOMs, work orders, inputs, yields, waste, quality and finished goods.
3. Research hospitality and accommodation, testing capacity, availability, reservations, deposits, service delivery and guest relationships.
4. Research transport and logistics as a domain in its own right, including dispatch, routing, custody, proof of delivery and carrier economics.
5. Reconcile reusable concepts across domains before proposing canonical data structures or migrations.

**Architecture principle:** model the real-world commercial event accurately once, then let multiple Mudaala systems use that shared fact. Do not create a separate truth for every screen, industry or AI assistant.

## Sources

- World Food Programme, *Annual Country Report 2025 — Uganda*: https://wfp.tind.io/nanna/record/131919/files/ELR%204138.pdf?registerDownload=1&version=1&withMetadata=0&withWatermark=0
- J-PAL, *Building Market Linkages for Smallholder Farmers through a Digital Marketplace in Uganda*: https://www.povertyactionlab.org/evaluation/building-market-linkages-smallholder-farmers-through-digital-marketplace-uganda
- ATAI, *Building a Digital Marketplace for Agriculture in Uganda*: https://www.atai-research.org/building-a-digital-marketplace-for-agriculture-in-uganda/
- Bergquist and McIntosh, *Search Costs, Intermediation, and Trade: Experimental Evidence from Ugandan Agricultural Markets*: https://economics.yale.edu/sites/default/files/2024-12/Kudu_paper.pdf
- *Food Policy* (2025), *The unmet financial needs of intermediary firms within agri-food value chains in Uganda and Bangladesh*: https://www.sciencedirect.com/science/article/pii/S0306919225000429
- FAO, *From parish to market: How FAO supported Uganda to develop a National Agricultural Marketing Strategy*: https://www.fao.org/in-action/mafap/success-stories/from-parish-to-market--how-fao-supported-uganda-to-develop-an-agricultural-marketing-strategy-for-its-parish-development-model/en
- Uganda Ministry of Agriculture, Animal Industry and Fisheries, *Strategic 12 Campaign-Enterprise Guides*: https://www.agriculture.go.ug/strategic-12-campaign-enterprise-manuals/

## Research limitations

This is desk research. WFP programme results, a specific Kudu field experiment, a cross-country intermediary finance study and a national strategy describe different populations and evidence types; they must not be combined into one representative estimate of Uganda's agricultural economy. The research does not replace commodity-level field interviews, legal review, current standards verification or direct workflow observation.
