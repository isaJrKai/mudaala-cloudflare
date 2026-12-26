# Mudaala Agentic Commerce Network — Research Findings

**Date:** 2026-12-26  
**Scope:** Customer intelligence, merchant operating agents, agentic commerce, behavioural engagement, dispatch, privacy, trust and Uganda-first implementation.

## 1. Executive synthesis

The strongest direction in current commerce research is not “put a chatbot on every page.” It is to connect customer intent to real, permissioned commerce capabilities: catalogue, inventory, price, checkout, order state, delivery and after-sales service. The winning systems combine:

- a context-aware customer interface;
- structured, current product and business data;
- workflow execution across existing commerce services;
- memory that is useful but scoped and controllable;
- event-driven coordination;
- human escalation and clear accountability;
- measurable operational and economic feedback.

Alibaba's 2026 Qwen/Taobao announcements provide a concrete China case. Alibaba described a Qwen shopping assistant connected to Taobao/Tmall catalogue, product reviews, order management, logistics and after-sales. Its earlier January 2026 release connected Qwen with Taobao, instant commerce, Alipay, travel and mapping services to complete selected multi-step tasks after user confirmation. Alibaba also described Wukong as an enterprise agent platform for merchant workflows. These are company-reported product capabilities, not independent proof of profitability or accuracy. The transferable lesson is ecosystem integration: AI becomes useful when it can act through authoritative services, not merely describe them.

Meituan's published delivery algorithm explanations show a second lesson: local commerce optimization is multi-objective. Dispatch considers customer delivery time, merchant readiness, rider workload, rider location, existing jobs, route compatibility and safety. Meituan also describes rider ability to reject or transfer work, human escalation/reassignment, workload limits, route feedback and compensation adjustments for difficulty. Mudaala should optimize buyer, merchant and rider outcomes together rather than maximize delivery speed at any cost.

Research into production agent memory and multi-agent security shows why “one agent per person” cannot mean unrestricted persistent memory. Memory scope, access, retention, correction, deletion and audit need to be designed before collection. Multi-agent communication and shared memory create internal privacy exposure that is invisible if only final customer-facing responses are audited.

## 2. Customer intelligence: a dynamic state, not a fixed persona

### Finding

A buyer's intent changes by task, category, budget, urgency, availability and life context. A permanent persona such as “discount shopper” is an over-compression of a changing person. The useful model is a time-aware customer state assembled from:

1. **Explicit facts:** information the buyer deliberately gives Mudaala, such as a budget, size, preferred language or delivery preference.
2. **Observed events:** first-party actions, such as searches, product views, saved items, enquiries, purchases, order outcomes and feedback.
3. **Inferences:** probabilistic estimates, such as likely replenishment timing or preference for a product attribute.
4. **Current session state:** the immediate task, constraints and unresolved question.
5. **Relationship state:** trusted shops, previous service outcomes, saved products and open cases.
6. **Uncertainty and recency:** confidence, provenance, last observed time and expiry.

The user's “quantum position” is treated here as a metaphor for a whole, contextual and changing customer—not as a claim that quantum computing is needed. In engineering terms this is a **belief/state representation**: the system maintains multiple hypotheses about current intent and updates them as evidence arrives.

### Recommended customer state representation

Each memory or inferred feature should carry:

- subject/customer scope;
- fact or typed feature;
- source: explicit, observed, derived or external;
- purpose and lawful basis/consent where relevant;
- confidence and supporting event references;
- observed-at and last-confirmed-at;
- expiry/decay policy;
- sensitivity classification;
- correction, suppression and deletion status.

Do not store an LLM-generated paragraph as the sole customer profile. Keep canonical structured facts and compact derived features. Retrieve only the minimum context needed for the current task.

### Example

The same buyer may be:

- budget-constrained when buying groceries;
- quality-first when buying a laptop;
- urgent when replacing a broken work tool;
- exploratory when browsing fashion.

The customer agent should infer intent per journey and ask a clarifying question when evidence is insufficient. It must not treat historical behaviour as consent or as a binding instruction.

### Product implications

- Build task-level intent and preference features rather than broad demographic labels.
- Support cold-start buyers without requiring an account or lengthy onboarding.
- Let a buyer inspect, correct and clear saved preferences.
- Allow guest discovery and guest checkout paths where the transaction design permits; create persistent customer memory only with an appropriate identity and privacy basis.
- Separate session memory, durable preferences, transaction records and derived analytics.
- Do not infer or target sensitive traits, income, health, religion, ethnicity, political views or other protected/sensitive attributes.

## 3. The customer agent: advocate, not surveillance profile

The customer agent should coordinate six capabilities:

1. **Intent understanding:** turn a natural-language need into product/category/attribute constraints.
2. **Discovery and comparison:** retrieve eligible products and compare grounded facts: price, availability, quality evidence, seller, delivery options and return terms.
3. **Budget/value reasoning:** compare total cost and trade-offs; never infer income or financial class.
4. **Timing:** handle urgency, saved-item changes and plausible replenishment reminders.
5. **Journey assistance:** preserve context across search, enquiry, checkout, delivery and after-sales.
6. **Care and resolution:** identify unresolved problems, summarize evidence and route to an accountable human.

The agent should not become an invisible salesperson that maximizes conversion regardless of buyer welfare. It should optimize buyer-defined goals subject to truthful information, availability, policy and explicit authorization.

### Customer outcomes to evaluate

- time to a suitable product, not merely time to click;
- product relevance and comparison usefulness;
- buyer-reported confidence;
- search-to-enquiry/order conversion, with each stage separately defined;
- cancellation, return and complaint rates;
- successful delivery and repeat purchase;
- opt-out, mute and notification complaint rates.

## 4. The merchant's virtual ten-person team

### Finding

Alibaba's Wukong announcement is a useful enterprise reference: the merchant-side opportunity is workflow assistance across product listing, store management, advertising and customer service, with enterprise permissions and processes preserved. The practical lesson is to automate repeatable work around the merchant's existing business records, not build ten independent chatbots.

### Proposed ten capabilities

| Capability | Work performed | Human boundary |
|---|---|---|
| Sales representative | Answer product questions, prepare replies, follow up on qualified enquiries | Merchant approves commitments, exceptions and negotiation limits |
| Customer relationship manager | Summarize relationship history, feedback and follow-up needs | No unsolicited contact outside consent/policy |
| Merchandiser | Draft product titles, attributes, descriptions and photo guidance | Merchant confirms factual claims and publication |
| Inventory assistant | Track declared stock, stock changes and possible replenishment | Never treat inferred availability as confirmed |
| Market researcher | Summarize aggregate demand, no-result searches and relevant public competitor offers | No leakage of buyer identity or competitor confidential data |
| Pricing assistant | Calculate margin scenarios and compare public market prices | Merchant owns final price; no collusion or automatic repricing |
| Marketing assistant | Draft campaigns and identify relevant consented audiences | Merchant approves spend, claims and campaign launch |
| Order coordinator | Summarize new orders, acceptance deadlines, preparation and handover | Seller acceptance and stock commitment are authoritative |
| Delivery coordinator | Request quotes, match eligible independent riders and surface exceptions | Dispatch rules, rider choice and safety safeguards govern assignment |
| Finance analyst | Summarize sales, costs, fees, settlements and cash-flow questions | Ledger is authoritative; no autonomous fund movement |

The owner should not see ten dashboards. The shop home should present a prioritized work queue: **what happened, why it matters, what action is recommended, expected impact, confidence and one-click route to the relevant record**.

### Small-shop design

- Work on mobile-first, low-bandwidth, intermittent-connectivity assumptions.
- WhatsApp can be an intake/notification surface, but Mudaala remains the canonical record and authorization boundary.
- Support voice, photo and short text where they reduce effort; never silently publish AI-generated product claims.
- Use Luganda and local product vocabulary as explicit research/evaluation dimensions.
- Show only a few high-value tasks at a time; group low-priority insights into a daily/weekly digest.
- Make every suggestion actionable and explain what data supports it.

## 5. Agent-to-agent commerce: two principals, one trusted coordinator

### Core distinction

The buyer agent and merchant agent have different principals and legitimate interests:

- **Buyer agent:** acts within the buyer's instructions and budget, prioritizes suitability, truth, service and buyer consent.
- **Merchant agent:** acts within the merchant's instructions, price floor, inventory truth, service capacity and business policy.
- **Mudaala coordinator:** supplies shared protocols, verified catalogue/availability/order state, fair comparison, transaction orchestration, permissions, audit and dispute pathways.

This creates a negotiation/coordination boundary, not unrestricted access to each other's private memory.

### Standards landscape

- **MCP (Model Context Protocol):** a way for a model/agent to call tools and access context. It does not by itself define the complete commerce transaction or prove user authorization.
- **A2A (Agent2Agent):** a way for agents/services to communicate and delegate tasks. It does not by itself guarantee that a payment or business action is authorized.
- **UCP (Universal Commerce Protocol):** an emerging commerce capability protocol describing business/platform capability discovery and standardized commerce functions such as checkout, identity linking and order lifecycle. Its published overview separates payment instruments from payment handlers and emphasizes tokenized credentials and authorization.
- **ACP (Agentic Commerce Protocol):** an alternative/adjacent commerce integration approach associated with product feeds, checkout sessions and delegated payment patterns. Mudaala should monitor compatibility, not prematurely implement multiple protocols.
- **AP2 / payment mandates:** relevant to explicit authorization and transaction integrity when agents are eventually permitted to initiate payments.

Recommendation: build a **Mudaala internal commerce capability contract** first. Keep it transport-neutral and map it to external protocols only when there is a concrete integration partner or distribution channel. Do not expose internal database models as an agent API.

### Authorization model

Every agent action should include:

- principal (buyer, merchant, rider, Mudaala operations);
- acting agent/service identity;
- delegated scope and allowed action;
- target resource and tenant;
- purpose;
- monetary/quantity/time limits where relevant;
- expiry and revocation;
- user confirmation evidence for consequential actions;
- idempotency key and trace ID.

A natural-language request such as “find me a phone” does not authorize a purchase. “Buy this exact phone for UGX X including delivery from seller Y” can become a specific, expiring mandate after the buyer confirms it.

## 6. Behaviour-driven notifications: decide before sending

### Finding

A notification engine should be a policy and decision system, not a cron job that broadcasts messages. A valid notification requires a verified trigger, a useful action, a permitted channel and an acceptable time.

### Proposed decision sequence

1. **Trigger:** a validated event or a time-based prediction with sufficient confidence.
2. **Eligibility:** recipient, relationship, product/order state and channel permission.
3. **Relevance:** does this help with the recipient's current task?
4. **Urgency:** what is the cost of waiting?
5. **Suppression:** already resolved, recently contacted, muted, opted out, quiet hours, duplicate or stale?
6. **Channel choice:** in-app, push, email, WhatsApp or SMS based on urgency, content and consent.
7. **Content:** short, factual, localized, one clear action.
8. **Delivery:** idempotent, retried safely and recorded.
9. **Outcome:** delivered/opened/clicked/action completed/unsubscribed/complained, where legally and technically measurable.
10. **Learning:** adjust rules using aggregate utility and complaint outcomes, not raw engagement maximization alone.

### Channel policy

- **In-app:** activity centre, persistent tasks and non-urgent information.
- **Push:** timely, concise, high-value events such as order status or a relevant saved-item change.
- **Email:** receipts, order summaries, useful recommendations, seller performance summaries, feedback requests and lifecycle messages.
- **WhatsApp/SMS:** only where the user has consented and the message is appropriate under channel/provider rules; keep transactional and marketing categories separate.
- **No message:** the default when relevance, permission or timing is weak.

A customer who unsubscribes from marketing must still receive essential transactional service messages where legally permitted and necessary to fulfil the transaction. Marketing opt-out must not disable operational order updates.

### Existing Mudaala reuse

The inspected `Notification` model already has `source`, `dedupeKey`, `scheduledFor`, snooze/archive/dismiss/complete lifecycle fields and push delivery attempt/lease/status fields. `notification-policy.ts` centralizes active/retry predicates; `push-delivery.ts` claims before sending and bounds retries. The current retry selector is intentionally limited to GROWTH/SOCIAL notifications. Extend this with explicit channel consent/preferences, quiet hours, contact frequency and decision provenance only after checking the full current notification and email code paths. Do not replace these controls with a new parallel notification table.

## 7. Logistics and marketplace intelligence

Meituan's public algorithm explanations make clear that dispatch is a multi-sided optimization problem. It considers rider time capacity, current assigned workload, route compatibility, predicted delivery time, merchant preparation, customer expectation and rider safety. It also describes rider rejection/transfer, station-level reassignment and rider feedback mechanisms. Its published pricing explanation describes rider compensation as base delivery pay shaped by difficulty plus temporary local supply-demand incentives, with distance, handover time, route fit, time period and goods weight/volume among the factors.

Implications for Mudaala:

- Do not price delivery only as a fixed distance multiplier or percentage of basket value.
- Separate customer delivery charge, rider payout, platform coordination margin, partner/provider fee and actual operating cost.
- Model pickup/dropoff count, detour, route compatibility, time window, merchant preparation, waiting, package weight/volume, return trip, failed delivery and local supply-demand pressure.
- Batch orders only when the route is genuinely compatible and service promises remain achievable.
- Give riders transparent offers, expected workload, payout components, acceptance choice, support and exception reporting.
- Use route estimates as ranges with confidence, not false-precision promises.
- Build human dispatch/reassignment capability before attempting full algorithmic autonomy.
- Include rider welfare and safe workload limits in the objective function.

### Multi-objective dispatch scorecard

Optimize a constrained objective across:
- buyer on-time delivery and service quality;
- merchant ready-to-pickup wait;
- rider net earnings per active hour;
- rider travel/workload safety;
- total cost per completed delivery;
- route density and empty kilometres;
- failed delivery and return rates.

Never optimize only for shortest ETA if doing so shifts unreasonable unpaid waiting or unsafe pressure onto riders.

## 8. Demand intelligence and fair merchant competition

Mudaala already has `ShopSearchTermDaily` and `MarketplaceSearchTermDaily` aggregate tables, each with searches and zero-result counts. These provide a starting point for demand/supply-gap intelligence. They do not establish unique customer counts, purchase intent or completed sales.

Build a conversion evidence ladder:

`search → product impression → product view → save → enquiry → seller response → order → payment confirmed → fulfilment → delivery → return/refund → repeat purchase`

Each stage must retain its own meaning. A click is not a conversation; an enquiry is not a sale; a seller-recorded sale is not automatically a buyer-confirmed marketplace order.

Seller analytics should use privacy-preserving aggregation thresholds, shop-scoped access and time windows. Do not expose raw searcher identities or other shops' private customer data. Allow legitimate competition on genuine price, quality, stock, service and delivery performance. Detect fabricated discounts, fake scarcity, review manipulation and false stock claims.

## 9. Privacy, security and agent safety

The Microsoft multi-agent architecture guidance emphasizes defining memory scope at write time, explicit user control, retention/deletion and access audit. A recent AgentLeak benchmark reports that internal agent-to-agent channels and shared memory can expose data that would not appear in final responses. The exact benchmark numbers are research-specific and should not be treated as a universal production rate; the general lesson is important: **internal agent messages are data flows and must be protected and audited**.

Required controls:

- tenant/shop/customer-scoped access checks on every read and write;
- purpose limitation and data minimisation;
- explicit distinction between public catalogue facts and private customer/shop memory;
- no customer memory shared with a merchant unless the customer deliberately disclosed the relevant information for that transaction;
- no merchant cost/margin or private stock strategy exposed to buyers/competitors;
- redact secrets, payment credentials and unnecessary PII from model context and logs;
- treat listing text, uploaded images, reviews, emails and tool results as untrusted prompt-injection surfaces;
- tool allowlists, typed schemas, output validation and server-side authorization;
- confirmation for purchases, price changes, campaign spend, refunds, account actions and other high-impact operations;
- idempotency, replay protection, rate limits and bounded model/tool budgets;
- immutable audit trail for memory access/change and consequential actions;
- visible memory controls, correction, export/deletion and expiry;
- incident containment, agent kill switch and deterministic fallback.

## 10. Research limitations and open questions

- Vendor announcements describe intended product capabilities; independent evidence of long-term economics, customer satisfaction and failure rates is limited.
- Meituan's published explanations are useful operational disclosures, not a full reproducible specification of its proprietary optimization stack.
- UCP/ACP/A2A/MCP are evolving. Protocol choice should be driven by actual partners, interoperability tests and security review.
- The existing repository documentation contains proposed intelligence architecture and modules; proposed documentation is not implemented production capability.
- Mudaala must test local language quality, low-bandwidth performance, WhatsApp cost, Uganda payment workflows, merchant readiness and independent rider supply with real consenting pilot participants.

## 11. Primary sources and further reading

### China / commerce execution
- Alibaba Group, [Qwen connected to Taobao and agentic shopping experience](https://home.alibabagroup.com/en-US/document-1991231293551017984) (11 May 2026).
- Alibaba Group, [Qwen app integration across Taobao, instant commerce, Alipay, travel and mapping](https://home.alibabagroup.com/en-US/document-1948497434959151104) (15 January 2026).
- Alibaba Group, [FY2026 results and Wukong merchant/enterprise agent platform](https://data.alibabagroup.com/ecms-files/1532295521/5b1cb883-8d00-4237-a148-6631cc12a5d2/Alibaba%20Group%20Announces%20March%20Quarter%202026%20and%20Fiscal%20Year%202026%20Results.pdf).
- Reuters, [Alibaba plans Qwen-Taobao agentic shopping integration](https://www.reuters.com/world/asia-pacific/alibaba-integrate-qwen-ai-with-taobao-launch-agentic-shopping-source-says-2026-05-10/) (independent reporting; distinguish reported plans from official launch detail).

### Dispatch and rider economics
- Meituan, [order assignment algorithm disclosure](https://www.meituan.com/news/NN250825125002496) (24 August 2025).
- Meituan, [how rider delivery fees are calculated](https://www.meituan.com/news/NN250825116003880) (23 August 2025).
- Meituan, [ETA estimation and protection-time explanation](https://www.meituan.com/news/NN250825131002446) (25 August 2025).
- Meituan Technology, [KDD 2024 research on batch order assignment and route aggregation](https://tech.meituan.com/2024/07/26/KDD-2024.html).
- Meituan, [algorithm transparency and governance](https://www.meituan.com/newsroom/algorithm-transparency).

### Commerce protocols
- Universal Commerce Protocol, [core concepts](https://github.com/Universal-Commerce-Protocol/ucp/blob/main/docs/documentation/core-concepts.md).
- UCP, [specification overview and payment trust model](https://ucp.dev/2026-01-11/specification/overview/).
- W3C, [2026 workshop report: E-Commerce for Humans and AI Agents](https://www.w3.org/2026/ecommerce-agents/report.html) — highlights semantic interoperability, identity, delegated authority and shared vocabularies.
- arXiv, [A Formal Analysis of Agent Payment Protocols](https://arxiv.org/abs/2609.00060) — emerging academic security analysis; not a protocol endorsement.

### Agent memory and safety
- MongoDB, [Memory Data Layer for Multi-Agent Retail Advisor](https://www.mongodb.com/docs/atlas/architecture/current/solutions-library/retail-multi-agent-advisor/) — vendor reference architecture illustrating customer context, short/long-term memory, specialist agents and traceability.
- Microsoft, [Long-Term Memory guidance in multi-agent reference architecture](https://github.com/microsoft/multi-agent-reference-architecture/blob/main/docs/memory/Long-Term-Memory.md).
- IEEE, [AgentLeak: internal-channel privacy leakage in multi-agent LLM systems](https://xplorestaging.ieee.org/document/11569042/).
- arXiv, [Security of Autonomous LLM Agents in Agentic Commerce](https://arxiv.org/abs/2604.15367).

### Retail strategy / customer research
- BCG, [How Retailers Can Reinvent the Digital Flywheel for Agentic Commerce](https://www.bcg.com/publications/2026/retailers-win-ai-shopping-agents) (21 October 2026). Treat survey findings as a sample of retailers, not a universal forecast.
- Journal of Retailing and Consumer Services, [AI or human: how information type affects customer-service agent preferences](https://www.sciencedirect.com/science/article/pii/S096969892500400X) (February 2026).

### Mudaala's existing internal foundations
- [Commerce Intelligence Architecture](../../COMMERCE_INTELLIGENCE_ARCHITECTURE.md).
- [40-module registry](../../COMMERCE_INTELLIGENCE_40_MODULES.md).
- [WhatsApp Merchant Assistant plan](../../../WHATSAPP_MERCHANT_ASSISTANT_PLAN.md).
- [Repository README](../../../README.md).
