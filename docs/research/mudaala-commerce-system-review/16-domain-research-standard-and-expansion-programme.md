# Mudaala Domain Research Standard and Expansion Programme

**Research series:** Mudaala Commerce System Review  
**Research date:** 11 December 2026  
**Status:** Canonical research method — not an implementation specification

## 1. Purpose

Mudaala is being developed as a connected set of systems that help people and organisations conduct, coordinate and understand commerce. Its depth must come from understanding the real domains in which commerce happens: their actors, work, resources, obligations, decisions, economics, evidence and exceptions.

The objective is not to collect a long list of features. It is to build a reliable understanding of how real businesses and commercial networks operate, then design shared foundations and domain-specific capabilities that preserve those realities.

This research programme also prepares a future knowledge foundation for Mudaala intelligence and AI. That foundation must be structured, sourced, permission-aware and continuously corrected by evidence.

## 2. What counts as a domain

A domain is a coherent area of real-world work with its own:
- Participants, organisations, roles and authority.
- Purpose, outcomes and operating economics.
- Resources, assets, goods, services and information.
- Events, decisions, commitments and obligations.
- Processes, states, handoffs and exceptions.
- Risks, regulation, standards and evidence.
- Language, measurements, units and specialist concepts.

A domain is not automatically a product module, navigation item, database schema or separate application. One domain may use several Mudaala systems; one shared system may support many domains. Boundaries should emerge from responsibility and meaning, not from the current UI.

## 3. Required depth for every domain study

Every domain research document must investigate the following dimensions. A short generic feature list does not satisfy this standard.

### 3.1 Purpose and outcomes
- What work is the domain responsible for?
- What outcomes matter to each participant?
- What is success, failure, waste, loss or harm?
- Which outcomes are measurable and which require qualitative judgement?

### 3.2 Actors, organisations and authority
- Individuals, businesses, groups, institutions and intermediaries.
- Roles one actor may perform simultaneously.
- Ownership, custody, representation, membership and delegated authority.
- Who can propose, negotiate, approve, execute, inspect, dispute or reverse an action?
- Informal actors and businesses that do not fit formal organisational categories.

### 3.3 Operating models and economics
- How value is created, exchanged, financed and captured.
- Revenue, cost, margin, working capital and cash-cycle realities.
- Incentives, commissions, fees, credit, risk allocation and bargaining power.
- Who benefits, who bears costs and who may be excluded.
- How the domain differs by scale, formality, geography and business maturity.

### 3.4 Resources and objects
- Goods, services, people, labour, equipment, facilities, money, information and rights.
- Identity, classification, ownership, location, condition and availability.
- Units, quantities, conversions, capacity, constraints and useful life.
- Domain-specific attributes that must not be flattened into generic text fields.

### 3.5 Events and lifecycle
- What happens from initial intent to final outcome.
- State transitions, preconditions, responsible actors and timestamps.
- Negotiation, revision, cancellation, failure, return, dispute and recovery.
- Distinction between a claim, an intention, an agreement, an action and a verified outcome.
- Events that must be immutable or append-only for accountability.

### 3.6 Workflows and handoffs
- Common and uncommon end-to-end journeys.
- Internal handoffs and cross-business handoffs.
- Paper, phone, SMS, WhatsApp, in-person and software-assisted work.
- Offline operation, delayed synchronisation and interrupted workflows.
- Human work that software should support rather than pretend to eliminate.

### 3.7 Information and records
- Records created, updated, consumed and retained.
- Authoritative source for each fact.
- Provenance, versioning, corrections, auditability and retention.
- Private, shared, confidential and public information.
- What different actors are entitled to see and why.

### 3.8 Quality, standards and evidence
- Domain standards, inspection methods and acceptance criteria.
- Who is qualified or authorised to make an assessment?
- What evidence is required, optional, disputed or unavailable?
- How claims are verified and how uncertainty is represented.
- Differences between seller assertion, buyer acceptance and independent certification.

### 3.9 Risk, law and governance
- Operational, financial, safety, privacy, fraud, market and counterparty risks.
- Applicable jurisdictions, regulators, standards and licences.
- Consent, rights, liability, disputes and remedies.
- Which questions require qualified legal, accounting or domain-professional review.
- What Mudaala must not claim, guarantee or perform without authority.

### 3.10 Technology and accessibility
- Existing software, open standards, interoperability and common data formats.
- Smartphone, feature phone, agent-assisted, paper and offline realities.
- Connectivity, affordability, device access, literacy and language.
- Accessibility and inclusion for small, informal or geographically remote operators.
- Where automation helps and where it creates fragility or exclusion.

### 3.11 Intelligence and decision support
- Decisions people make and information needed at decision time.
- Forecasts, recommendations, anomaly detection and scenario analysis.
- Required evidence, confidence, uncertainty and explanation.
- Human approval and controls for consequential actions.
- Feedback from actual outcomes to improve future recommendations.

### 3.12 Exceptions and failure modes
- Partial fulfilment, late work, shortages, overages, damage and loss.
- Fraud, disputes, errors, reversals, duplicate records and conflicting claims.
- Power, network, device, provider and transport failures.
- Recovery, compensation, escalation and audit evidence.
- How the domain behaves when a critical actor or service disappears.

### 3.13 Field validation and evidence quality
- Primary sources, research papers, government data, standards and practitioner accounts.
- Study population, sample, date, geography, methodology and limitations.
- Conflicting findings and questions that cannot yet be answered.
- Direct observation and interviews needed before product decisions.
- Clear separation of documented fact, interpretation, hypothesis and proposal.

## 4. The cross-domain comparison

After each domain study, extract concepts into four groups:

1. **Shared commercial foundations:** concepts with stable meaning across many domains, such as party, organisation, offer, request, agreement, commitment, quantity, location, invoice, payment, evidence and event.
2. **Reusable operating capabilities:** capabilities that can support several domains, such as procurement, inventory, scheduling, quality, fulfilment, finance, workforce and reporting.
3. **Domain-specific extensions:** concepts whose meaning depends on a particular discipline, such as crop harvest, construction bill of quantities, hotel room-night, manufacturing bill of materials or clinical batch handling.
4. **Unresolved boundaries:** concepts that appear shared but may have materially different meanings, legal implications or lifecycles across domains.

Do not force concepts into a universal model prematurely. A shared name does not prove shared semantics.

## 5. Knowledge foundation for future Mudaala intelligence

The long-term objective is to make domain knowledge computable, traceable and usable by future AI systems. Research documents are the human-readable layer; they are not, by themselves, a structured knowledge base.

Each canonical knowledge item should eventually support the following fields or equivalent structures:

| Knowledge element | Required meaning |
|---|---|
| Stable identifier | Durable machine-readable identity |
| Canonical name and aliases | Preferred term and local/industry vocabulary |
| Definition | Precise meaning in context |
| Scope and exclusions | What the concept does and does not mean |
| Domain and jurisdiction | Where the definition applies |
| Actor roles | Who can create, assert, inspect, approve or use it |
| Typed relationships | Explicit links to other concepts and records |
| Lifecycle | States, transitions, preconditions and responsible roles |
| Rules and constraints | Conditions, calculations and prohibited transitions |
| Units and data types | Correct quantities, currencies, dates and typed attributes |
| Evidence requirements | Sources, methods, confidence and verification status |
| Provenance and version | Origin, author, date, change history and supersession |
| Permissions and purpose | Who may access or use the knowledge, and for what |
| Examples and counterexamples | Cases that clarify meaning and prevent misuse |
| Outcome links | What happened after a decision or action |

This is a target knowledge contract, not an instruction to create one giant table or graph. Storage may use relational records, typed JSON, document indexes, event histories, graph relationships or a combination, chosen after cross-domain modelling and security review.

## 6. Rules for AI readiness

Future AI must operate over governed knowledge and operational evidence, not just prose.

1. **Provenance first:** every material fact should be traceable to its source, author, timestamp and method.
2. **Epistemic separation:** distinguish observed facts, user assertions, external sources, estimates, derived calculations, inferences and generated suggestions.
3. **Time awareness:** facts such as price, stock, availability, policy and standards can expire. Preserve effective time and recorded time where needed.
4. **Context awareness:** a rule may depend on commodity, business type, geography, jurisdiction, contract or date.
5. **Tenant and purpose boundaries:** retrieval must enforce the same access rules as the underlying records. A model must not expose another business's private data.
6. **Evidence-backed answers:** answers should identify supporting records and disclose missing or conflicting evidence.
7. **Uncertainty:** estimates and predictions must carry assumptions, confidence or ranges where meaningful.
8. **No fabricated completion:** a recommendation, message, click or generated document is not proof that a real-world action occurred.
9. **Human authority:** AI may prepare, compare, explain and recommend; consequential actions require explicit authority and durable approval.
10. **No self-certification:** AI cannot make its own generated claim into independent verification.
11. **Feedback with controls:** outcomes can improve models and rules only under lawful, transparent data-use and retention policies.
12. **Evaluation:** maintain domain-specific test cases, counterexamples, failure cases and measurable quality criteria before enabling consequential AI workflows.

## 7. Research programme: domains to expand

The following is a working landscape, not a claim that the list is exhaustive or that every domain must become a separate module. Each study should use the full standard above and identify further domains discovered during research.

### A. Core business operations
- Sales and commercial relationship management.
- Marketing, demand generation and customer acquisition.
- Customer service, support and retention.
- Finance, accounting, treasury, cash management and obligations.
- Management, planning, governance and decision-making.
- Workforce, people, roles, skills, payroll and task coordination.
- Procurement, supplier management and sourcing.
- Inventory, warehousing and asset management.
- Fulfilment, delivery, transport and returns.
- Risk, compliance, audit, identity and trust.

### B. Production and value creation
- Agriculture, livestock, fisheries and food value chains.
- Manufacturing, processing and industrial operations.
- Construction, contracting and project-based businesses.
- Repair, maintenance and field services.
- Professional and knowledge services.
- Creative work, media, events and intellectual property.
- Energy, utilities and resource distribution.

### C. Place, capacity and experience
- Retail, wholesale and distribution.
- Hospitality, accommodation and food service.
- Real estate, facilities and property operations.
- Healthcare service operations and medical supply chains, subject to strict health-data governance.
- Education, training and institutional services.
- Tourism, recreation and experience-based services.
- Transport, mobility and logistics.

### D. Network and institutional commerce
- Cooperatives, associations and collective enterprises.
- Public procurement and institutional buying.
- Import, export, customs and cross-border trade.
- Franchises, branches and multi-location enterprises.
- Marketplaces, agents, brokers and intermediaries.
- Finance providers, insurance and credit relationships.
- Circular economy, repair, reuse, recycling and waste recovery.

### E. Cross-cutting infrastructure
- Payments and financial infrastructure.
- Identity, permissions and delegated authority.
- Digital communication and conversational commerce.
- Data exchange, interoperability and standards.
- Evidence, provenance and traceability.
- Local language, accessibility and offline-first systems.
- AI, automation, orchestration and decision support.

## 8. Research sequence

A proposed sequence that tests increasingly complex operating realities:

1. Agriculture and food value chains — production, aggregation, quality, perishability and multi-party sourcing.
2. Construction and project-based businesses — quotations, contracts, materials, labour, equipment, milestones, variations and progress payments.
3. Manufacturing and processing — inputs, bills of materials, work orders, yields, quality, waste and finished goods.
4. Hospitality and accommodation — capacity, availability, reservations, deposits, service delivery and guest relationships.
5. Transport and logistics — routing, dispatch, custody, carrier economics, proof of delivery and exceptions.
6. Wholesale and distribution — price lists, credit, territories, sales representatives, replenishment and returns.
7. Professional and field services — scope, estimates, scheduling, labour, deliverables, acceptance and recurring work.
8. Healthcare supply and service operations — procurement, regulated goods, cold chain, traceability and strict personal-data boundaries.
9. Education and training — cohorts, enrolment, fees, attendance, delivery and credentials.
10. Real estate and facilities — property, tenancy, maintenance, occupancy, rent, contractors and assets.

The sequence can change when research uncovers a more foundational dependency or a high-value local domain. Research priority is not implementation priority.

## 9. Required deliverables for each domain

A domain is not considered deeply researched until it has:

- A domain map and glossary.
- Actor and authority map.
- End-to-end workflow maps, including exceptions.
- Operating model and economics analysis.
- Record and evidence inventory.
- Lifecycle and state distinctions.
- Standards, legal and risk issue map.
- Technology and accessibility landscape.
- Local and international evidence with limitations.
- Reusable concepts versus domain-specific extensions.
- AI/knowledge requirements and safety boundaries.
- Field questions and validation plan.
- Links to related domains and unresolved questions.

A domain summary should also state what is known, what is inferred, what remains unknown and which decisions must wait for validation.

## 10. Governance: research is not implementation permission

- Research documents do not authorise schema migrations, application changes, data collection or production deployment.
- Proposed concepts must be compared with current Mudaala records and capabilities before implementation.
- Existing authoritative records must not be duplicated to satisfy a new domain.
- A domain's full theoretical scope does not mean Mudaala should build every capability now.
- Implementation requires explicit scope, ownership, security and privacy review, acceptance evidence and release approval.
- Preserve the current release freeze and operational priorities until formally cleared.

## 11. The guiding principle

Mudaala should become deeply capable because it understands the real work taking place across commerce — not because it accumulates screens, labels or disconnected features.

**Understand the domain. Model its reality. Preserve evidence. Connect it to shared foundations. Keep domain-specific meaning intact. Let intelligence assist without replacing truth or authority.**

That is the standard for every domain we research next.
