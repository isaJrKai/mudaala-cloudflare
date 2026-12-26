# Mudaala Agentic Commerce Network
## Research findings and architecture direction

**Status:** Research and proposed architecture. Documentation only; no production code, schema, configuration, feature flags, or live customer data changed.
**Prepared:** 2026-12-26
**Repository baseline:** `main` at `3f527e349a75a24a6bd3ce772d55ab798f748186`
**Branch:** `research/agentic-commerce-network-2026`
**Product decision:** Fully coordinated commerce is the target transaction architecture.
**Purpose:** Turn Mudaala into an intelligent operating network in which customers receive a trusted representative, small merchants receive the capabilities of a much larger team, and Mudaala coordinates commerce from discovery through after-sales resolution.

---

## Executive finding

The strongest interpretation of the product direction is not “put a chatbot on every shop” or “run ten autonomous LLMs per merchant.” It is to build a **shared, event-driven intelligence and execution system** with distinct customer-side and merchant-side interests, specialised capabilities, persistent but bounded context, and deterministic commerce services underneath.

The customer should feel that Mudaala understands the whole shopping situation: what they are trying to accomplish now, what they have told us, what they have actually done, what constraints matter, what is uncertain, and what would help next. That context must change over time and by situation. A person is not a fixed persona.

The shop should feel like it has a ten-person team: sales, customer care, merchandising, inventory, market research, pricing, marketing, order coordination, delivery coordination and business analysis. These are **ten responsibilities**, not necessarily ten separate agents, models, or services. A single orchestrated shop intelligence layer should perform routine work, surface priorities and preserve the owner's authority.

The two sides should cooperate through Mudaala's marketplace contracts, not share private memories. A customer agent represents the customer's interests; a shop agent represents its shop; Mudaala enforces fair exchange, eligibility, privacy, payment, fulfilment and accountability.

The commercial result is the network effect: better customer intent signals improve merchant decisions; better stock and response improve discovery; more completed orders create route density; higher route density improves delivery economics; reliable fulfilment increases trust and repeat use.

## 1. What the research says

### 1.1 Customer digital twins: useful idea, dangerous metaphor if taken literally

A September 2026 Columbia Business School working paper describes customer digital twins for micro-personalisation. Its reported field experiments involved approximately 330,000 customers of a global financial institution and found positive conversion and prospective margin uplifts against business-as-usual offers. This is evidence that customer-level representations can improve relevance when tested against real outcomes. It is **not** direct proof that the same uplift will occur in a Ugandan multi-merchant marketplace: the sector, offer economics, data maturity and experimental setting differ.

Klaviyo's 2026 predictive analytics documentation offers a practical operational pattern: predicted next-order date, average time between orders, churn risk, predicted lifetime value and dynamic segments are derived from order histories. Its own requirements illustrate a crucial lesson: predictive models need sufficient, correctly mapped order history. Klaviyo documents a 500-ordering-customer and 180-day history threshold for some predictive CLV features. Mudaala must not manufacture certainty from sparse data.

**Mudaala implication:** create a customer context model with explicit facts, observed events, inferred preferences, confidence, provenance, last-observed time and expiry. Do not call every customer a “digital twin” in the UI or imply the system knows their private life. Start with transparent rules and simple statistics; introduce predictions only when data sufficiency and calibration tests justify them.

### 1.2 Agentic commerce is moving toward capability contracts, not free-form bot conversations

Google's Universal Commerce Protocol (UCP), introduced in January 2026 and documented through 2026, standardises commerce capabilities across consumer surfaces, merchants and payment providers. It describes capability discovery, product discovery, cart, checkout, payment handlers and order lifecycle. Google explicitly recommends REST as the default native-checkout transport; its stateless MCP transport is early access/beta and requires onboarding. Google also describes UCP compatibility with A2A, MCP and AP2.

This matters because Mudaala should expose real commerce capabilities through stable APIs and schemas, not rely on prompts as its integration contract. Agentic discovery must ultimately resolve to verified product data, current price/stock, merchant acceptance, a checkout session and auditable order lifecycle. UCP's merchant-centred model also reinforces that the platform can coordinate while merchants retain their commercial identity and relationship.

Google's current documentation also separates cart transfer from native checkout: a transferred cart still requires the receiving merchant system to validate availability and price. This is an important architectural rule for Mudaala: an agent-generated basket is only an intention until the authoritative commerce service validates it.

**Mudaala implication:** design internal capability contracts first. Keep external UCP/ACP-style compatibility as an adapter layer after Mudaala's own order, inventory, payment and fulfilment semantics are stable. Do not prematurely claim protocol compatibility or launch an unapproved external integration.

### 1.3 Multi-agent communication needs task boundaries and explicit authority

Google's A2A material describes agent discovery through Agent Cards and task-based interaction with explicit lifecycle states. A2A is useful for interoperability between independently operated agents without exposing their private prompts, models or internal memory. MCP is useful for an agent to invoke controlled tools and services. These are complementary patterns, not substitutes for domain APIs or business policy.

**Mudaala implication:** the customer agent and merchant agent should exchange typed requests and offers through a Mudaala coordination service. They should not read each other's private memory. Each action should have a task ID, actor, tenant scope, expiry, status and evidence. Tool permissions must be narrower than the agent's natural-language capability.

### 1.4 Lifecycle communication is a decisioning problem, not a campaign calendar

Braze documents frequency caps, rate limits, quiet hours and intelligent timing based on channel-specific interaction history. Klaviyo documents event- and prediction-triggered lifecycle flows across email, SMS, push and WhatsApp. These patterns show that mature engagement systems decide eligibility, timing, channel and suppression rather than merely scheduling blasts.

**Mudaala implication:** build one engagement decision service that asks: Is there a useful reason to contact this person? Is the information verified? Is the channel permitted? Is the timing appropriate? Has the customer already received a related message? Is the action still relevant? Sometimes the correct action is silence. Operational messages (payment, order, delivery, security) must be separated from promotional consent and suppression.

### 1.5 African logistics shows that the operating network matters as much as the app

YellowBIRD publicly describes Uganda/Kenya 3PL and virtual-fleet operations, same-day/next-day delivery, consolidated shipping, warehousing, tracking, returns, API integration and its Market by MoMo partnership. Its current website states more than 78,000 deliveries for that marketplace partnership. These are provider-published claims and should be validated commercially during partner due diligence, not treated as audited independent metrics.

Jumia's Uganda VendorHub says the platform supports sellers with delivery, money collection, customer service and after-sales; Jumia Logistics describes a distributed network of individual entrepreneurs and logistics providers. A 2026 French Chamber visit account of Jumia Uganda describes inbound verification, fulfilment, picking, packing, sorting, routing and dispatch. The lesson is operational: customer trust depends on the invisible chain of inventory accuracy, order handling, routing, delivery visibility and exception recovery.

**Mudaala implication:** the merchant agent cannot merely answer questions. It must eventually coordinate real order acceptance, preparation, pickup readiness, dispatch and returns through authoritative transaction services. The rider/partner workspace and operations workspace are part of the same system.

### 1.6 Evidence from SMB AI deployments supports augmentation, not unattended autonomy

Public vendor case studies describe AI assisting customer service, product information and frontline staff. They can help identify useful workflows, but vendor-reported savings and conversion figures are not neutral evidence and should not be used as Mudaala forecasts. A more durable design principle is to automate repetitive, reversible work and escalate consequential or ambiguous decisions to people.

**Mudaala implication:** the owner should receive a short, prioritised work queue, not a chat transcript or ten dashboards. Agents prepare drafts, identify exceptions and propose actions; the merchant confirms prices, stock claims, promotions, supplier commitments and consequential customer promises.

---

## 2. The customer intelligence model

### 2.1 Model the customer as a changing situation

The system should maintain a customer context made of separate, typed evidence classes:

| Evidence class | Example | How it may be used |
|---|---|---|
| Declared fact | Preferred delivery; selected language; stated budget for this search | Directly honour it, with edit controls |
| Observed event | Search, view, save, enquiry, order, return, channel interaction | Describe what happened, not why |
| Derived statistic | Repeat category interest, typical order interval, preferred channel | Use only with data sufficiency and a defined window |
| Inference | Likely replenishment need; possible price sensitivity in a category | Label as uncertain, expire and allow correction |
| Current task context | Looking for a phone today under a specified budget | Highest relevance during the active task |
| Service relationship | Existing order, complaint, return or support case | Use to complete the service obligation |
| Consent and preference | Marketing channel permission, quiet hours, opt-out | Enforce before engagement |

Do not infer protected or sensitive traits, income, health status, religion, political beliefs or intimate characteristics. Do not buy opaque identity graphs or scrape unrelated browsing histories. Do not turn a single action into a permanent label.

### 2.2 Suggested customer context record

This is a logical contract, not a proposed immediate Prisma migration:

- `subject_id`: internal pseudonymous customer identifier.
- `context_version`: monotonically increasing version.
- `declared_preferences[]`: value, scope, source, set_at, expires_at.
- `observed_signals[]`: event type, object reference, occurred_at, recorded_at, purpose.
- `derived_traits[]`: typed value, method/version, confidence/calibration band, evidence window, last_computed_at, expires_at.
- `active_intents[]`: task, constraints, freshness, status and user correction.
- `channel_preferences`: permitted channels, operational contact rules, quiet hours and per-channel engagement history.
- `consent_ledger[]`: purpose, channel, state, source, timestamp, policy version and withdrawal.
- `explanation_refs[]`: evidence references that explain why a recommendation or message was selected.
- `retention_policy`: purpose-specific retention and deletion lineage.

Keep raw event data, derived traits and operational transaction records logically distinct. Deleting a marketing profile must not erase records that must be retained for a lawful transaction, accounting or dispute; retention exceptions need documented legal basis and restricted access.

### 2.3 Context should be temporal and task-specific

A customer may have several simultaneous or successive intents. Use an intent object rather than a single global label:

- `intent_id`, `customer_id`, `category/product`, `constraints`, `urgency`, `delivery preference`, `budget if volunteered`, `confidence`, `source`, `created_at`, `last_confirmed_at`, `expires_at`, `status`.

Current-session intent should normally outrank older inferred preferences. An explicit correction should override an inference. A prediction should decay and expire. The system should ask rather than guess when an important constraint is unknown.

### 2.4 Customer agent responsibilities

1. **Intent interpreter:** translate natural language and searches into structured requirements.
2. **Discovery adviser:** retrieve eligible products and explain fit using verified catalogue facts.
3. **Value comparator:** compare total price, delivery charge, quality evidence and availability—not sticker price alone.
4. **Relationship memory:** recall customer-approved preferences and service history.
5. **Journey coordinator:** help move from discovery to a valid cart, order and delivery.
6. **Engagement decisioner:** select whether, when and how to communicate.
7. **Care advocate:** identify delays, complaints and unresolved service obligations.
8. **Feedback learner:** incorporate explicit feedback and observed outcomes without overfitting.

The agent should represent the buyer's interests. It must not accept hidden merchant payments to rank an option as best, invent scarcity, or obscure sponsored placement.

---

## 3. The ten-person shop: ten operating capabilities

The ten-person idea should be expressed as a shop operating system. One shop context and one task queue coordinate these responsibilities:

| Capability | Work it performs | Human boundary |
|---|---|---|
| 1. Sales representative | Answers product questions, follows up opted-in enquiries, prepares quotes | Owner approves promises and exceptional discounts |
| 2. Customer relationship manager | Maintains service context, feedback and repeat-purchase opportunities | No unsolicited or privacy-invasive outreach |
| 3. Merchandising specialist | Improves catalogue completeness, titles, photos and attributes | Seller confirms factual claims and publishing |
| 4. Inventory manager | Tracks declared stock, variants, low-stock signals and reservation conflicts | Unknown stock remains unknown; owner confirms corrections |
| 5. Market researcher | Summarises aggregated demand, search gaps and category movement | No exposure of individual buyer histories or other shops' private data |
| 6. Pricing analyst | Compares genuine public offers and seller-provided costs | Seller sets final price; no collusion or forced price parity |
| 7. Marketing manager | Drafts campaigns, offers and product visibility plans | Consent, budget and campaign approval required |
| 8. Order coordinator | Presents new orders, seller acceptance, preparation and handover tasks | Acceptance/rejection and stock commitment are accountable actions |
| 9. Delivery coordinator | Requests quotes, matches partners/riders, tracks handover and exceptions | No invented ETA or assignment; partner capacity must be confirmed |
| 10. Finance analyst | Explains sales, costs, margin, merchant receivables and settlements | Ledger is authoritative; agent cannot alter balances |

### 3.1 The owner experience

Do not present ten separate agent conversations. Present a single “Today” work queue with:

- **Needs your decision:** accept/reject order, confirm stock, approve price/offer, resolve dispute.
- **Ready to act:** answer enquiry, publish reviewed listing draft, prepare order, confirm pickup.
- **Worth your attention:** demand rising, listing has incomplete information, low-stock risk, delayed fulfilment.
- **Completed:** sales, delivered orders, settled amounts, customer feedback.

Each item must include the reason, evidence, urgency, expected benefit, proposed action and who is accountable. The shop owner can dismiss, correct, delegate or approve. Avoid fake urgency and empty recommendations.

### 3.2 Merchant agent memory and scope

Merchant memory is tenant-isolated and divided into:
- business facts the owner declared;
- shop catalogue and approved policies;
- shop-owned operational history;
- shop-specific aggregated demand and performance;
- tasks, decisions and outcomes;
- owner preferences and delegated authority.

Never place another merchant's confidential cost, customer list, supplier terms or private analytics into this context. Cross-market benchmarks must be aggregated, privacy-reviewed and sufficiently populated.

---

## 4. Customer-to-shop coordination

The customer and merchant agents should not negotiate through free-form hidden prompts. They should use a typed marketplace offer/fulfilment contract.

Example flow:

1. Customer states a need and constraints.
2. Customer agent creates a structured search request.
3. Discovery returns eligible candidate products using public catalogue and consented buyer context.
4. Merchant agent may return a verified offer: product/variant, current price, stock evidence, preparation estimate, delivery eligibility and offer expiry.
5. Mudaala validates eligibility, merchant authority, offer freshness and conflicts.
6. Customer agent compares offers against the buyer's stated priorities and explains trade-offs.
7. Buyer explicitly chooses and authorises checkout.
8. The commerce service validates stock and price again, creates order/fulfilment records and reserves stock atomically.
9. Seller accepts and prepares; payment and delivery progress through explicit state machines.
10. Mudaala tracks delivery, proof, reconciliation, support, returns and feedback.

A merchant agent cannot see the customer's full profile. It receives only the minimum request fields needed to answer the current request. A customer agent cannot read private merchant cost or inventory strategy. The platform may use permitted aggregated signals for marketplace liquidity without exposing raw private data.

### Agent offer contract (illustrative)

```ts
type MerchantOffer = {
  offerId: string
  shopId: string
  listingId: string
  variantId?: string
  price: { currency: "UGX"; minorUnits: number }
  availability: "CONFIRMED" | "LIMITED" | "UNKNOWN" | "UNAVAILABLE"
  stockEvidenceAt?: string
  preparationWindow?: { minMinutes: number; maxMinutes: number }
  fulfilmentOptions: Array<"PICKUP" | "DELIVERY">
  expiresAt: string
  evidenceRefs: string[]
}
```

The exact schema must be reviewed with the order domain before implementation. No client-supplied or model-generated field is proof of stock, price, payment or delivery.

---

## 5. Notification intelligence: decide whether to interrupt

### 5.1 Decision pipeline

Every outbound message should pass through these stages:

1. **Trigger validation:** was the event produced by a trusted domain action?
2. **Purpose classification:** transactional, service, security or marketing.
3. **Relevance:** does this event matter to this recipient now?
4. **Freshness:** is the underlying offer/order/state still current?
5. **Consent and legal basis:** is this purpose/channel permitted?
6. **Suppression:** has the user opted out, dismissed, resolved or already received an equivalent message?
7. **Frequency and quiet hours:** apply cross-channel caps and local-time rules.
8. **Channel selection:** choose the least intrusive channel likely to complete the task.
9. **Content grounding:** use only verified facts and safe templates.
10. **Delivery and feedback:** record provider outcome, deduplicate retries and measure downstream usefulness.

Transactional order, payment, delivery, safety and security messages must not be treated as promotional marketing. The system still needs a lawful basis and appropriate contact details for each purpose.

### 5.2 Candidate event triggers

- Buyer: saved product price change; genuine restock; seller response; accepted order; payment state; dispatch; delay; delivery proof; return status; requested feedback.
- Merchant: new enquiry; order needing acceptance; low-stock threshold; product demand gap; preparation deadline; customer complaint; settlement status; actionable weekly summary.
- Rider: new eligible job; assignment; pickup instructions; route change; delivery exception; settlement update.
- Operations: SLA at risk; unassigned job; partner capacity shortfall; failed payment callback; duplicate event; unresolved dispute.

Do not send a notification merely because a model predicts the user might click it. The expected user benefit must exceed interruption cost.

### 5.3 Channel policy

- In-app: persistent task inbox and non-urgent recommendations.
- Push: time-sensitive events where user has enabled it.
- Email: receipts, requested summaries, rich recommendations and feedback journeys.
- WhatsApp/SMS: important transactional events or explicitly opted-in engagement, with provider and regulatory rules respected.
- Phone/human care: complex or sensitive exceptions.

Use one cross-channel communication ledger so the same event is not sent simultaneously through email, push and WhatsApp. Store purpose, template version, event ID, recipient, channel, consent decision, suppression result, attempt and provider status.

### 5.4 Mudaala existing notification foundation

The inspected repository already has:
- notification lifecycle handling for read, archived, dismissed, completed and snoozed records;
- push retry logic with attempt limits, delay, claim/lease behaviour and invalid subscription removal;
- same-origin action URL validation;
- an existing scheduled cron in `wrangler.jsonc` every 15 minutes.

These are useful controls to reuse. They do **not** establish that Mudaala already has a full real-time, cross-channel event bus or an intelligent engagement decision engine. The current push retry query is limited to selected categories and a 48-hour window. Treat this as a foundation, not the finished design.

---

## 6. Architecture for the existing Mudaala stack

### 6.1 Keep a modular monolith first

Retain Next.js App Router, TypeScript, Cloudflare Workers/OpenNext, Supabase PostgreSQL via Hyperdrive, Prisma and existing storage. Do not create a microservice per agent. Build bounded domain services and a shared orchestration layer. Split deployment only when measured throughput, security isolation or independent scaling makes it worthwhile.

Proposed domains:
- identity, consent and customer context;
- merchant/shop context and authority;
- discovery, catalogue and inventory;
- enquiries and communication;
- orders, checkout and seller fulfilment;
- payment orchestration and financial ledger;
- logistics, dispatch, route and tracking;
- returns, disputes and customer care;
- notifications and lifecycle engagement;
- agent orchestration, task state and evaluation.

### 6.2 Data and event flow

PostgreSQL remains the source of truth. Use a transactional outbox for events that must follow a committed domain action. Consumers should be at-least-once and idempotent, with bounded retries, backoff and dead-letter handling. Never claim global exactly-once delivery.

A suitable envelope includes:
- event ID, event type, schema version;
- occurred-at and recorded-at timestamps;
- actor type and pseudonymous actor ID;
- tenant/shop scope;
- aggregate type and ID;
- purpose/consent context where applicable;
- minimal typed payload;
- trace/correlation ID.

Use Cloudflare Queues for durable asynchronous consumers when configured and tested. The current inspected `wrangler.jsonc` has a Durable Object binding for shared rate limiting and a 15-minute cron, but no declared Queue binding. Queue infrastructure is therefore a future configuration change, not an existing capability. Use Durable Objects for specific coordination needs, not as the universal database.

### 6.3 Agent execution contract

An agent task should include:
- task ID and idempotency key;
- initiating actor and authorised tenant scope;
- task type and version;
- minimal input references;
- permitted tools/actions;
- budget and deadline;
- approval requirement;
- status and retry policy;
- evidence and output references;
- final disposition and outcome.

The agent proposes or invokes a domain command. The owning domain service validates permissions, invariants and state transitions. Agents do not write arbitrary Prisma rows, edit ledgers, bypass moderation or directly mutate payment/order state.

### 6.4 Memory is not hidden chain-of-thought

Persist useful, inspectable operational memory:
- observations and their sources;
- user/merchant-stated preferences;
- goals and active tasks;
- tool calls and their outcomes;
- decisions and approvals;
- evidence references;
- summary versions and expiry.

Do not store raw hidden reasoning traces as product memory. Record concise decision summaries and evidence, not private chain-of-thought. The memory system must support correction, expiry, deletion lineage and audit.

### 6.5 Model routing and cost controls

Use models only where they add measurable value:
- LLM: conversational intent parsing, grounded explanation, draft responses, summarisation.
- Vision: optional product attribute extraction from merchant-supplied images.
- Conventional algorithms: retrieval, ranking baseline, frequency caps, route optimisation, inventory constraints, deduplication.
- Statistical/ML models: next purchase timing, demand forecasts, churn likelihood, ranking only after enough quality data.

Route by task complexity, not brand prestige. Apply model allowlists, pinned versions, structured outputs, timeouts, token/image limits, privacy minimisation, budget caps, telemetry and deterministic fallback. No agent should continuously run for every user/shop; invoke it on a meaningful event or request and cache/reuse safe derived results.

---

## 7. Trust, privacy and fair marketplace rules

Uganda's Data Protection and Privacy Act 2019 regulates collection and processing of personal information, consent and data-subject rights. Mudaala should obtain Uganda-qualified legal review of the exact product flows and applicable obligations before launch. The architecture should support purpose limitation, data minimisation, consent/withdrawal, access/correction, retention/deletion and processor accountability from the beginning.

Required product rules:
- Separate marketing consent from transactional service communications.
- Provide clear explanations and correction controls for inferred preferences.
- Do not infer sensitive attributes or use them for ranking/targeting.
- Keep customer and merchant agent memory private to its owner.
- Enforce row/tenant access in server-side domain services, not prompts.
- Expose only the minimum buyer request to merchants.
- Use aggregation thresholds and suppression to prevent seller analytics from revealing individuals.
- Do not expose one shop's private analytics, costs, supplier terms or customer list to another shop.
- Sponsored placement must be labelled and must not override eligibility, trust or relevance.
- No fabricated scarcity, fake reviews, fake discounts, hidden ranking payments or forced identical prices.
- Provide human escalation and appeal for consequential decisions.
- Record the model/policy version and evidence supporting an automated recommendation or action.

---

## 8. Build order and release gates

### Phase 0 — Verify the real baseline

- Re-audit schema, API routes, event producers, notification consumers, analytics and current WhatsApp state at implementation time.
- Map each capability in the 40-module registry to implemented, partial, proposed or retired status.
- Define event taxonomy, consent taxonomy, actor/tenant scopes and data-retention matrix.
- Establish current baselines for search-to-enquiry, seller response, contact conversion and notification delivery.

**Gate:** no schema change until the actual consumers, ownership and migration path are documented.

### Phase 1 — Shared context and agent task foundation

- Implement typed customer and merchant context contracts.
- Reuse existing saved products, searches, enquiries, sales, shop analytics and notification data where appropriate.
- Add provenance, freshness, confidence and expiry for derived context.
- Add task orchestration, audit events, policy checks, idempotency and budgets.
- Start with read-only shadow mode.

**Gate:** tenant isolation tests, consent tests, deletion/expiry tests, reproducible evaluations and zero critical cross-tenant leakage.

### Phase 2 — Merchant team pilot

Start with three high-value capabilities, not all ten at once:
1. Sales/enquiry assistant.
2. Catalogue/merchandising assistant.
3. Shop performance and demand analyst.

Provide a single owner work queue. Use WhatsApp as an interface only after secure sender linking and the existing listing pipeline are fully verified. Keep every publish/price/stock commitment under merchant confirmation.

**Gate:** measured reduction in response time and admin work without increased incorrect claims, complaints or unwanted messages.

### Phase 3 — Customer agent pilot

- Intent-aware discovery and comparison.
- Explicit preference memory and correction.
- Search no-result and supply-gap handling.
- Customer-controlled notification preferences.
- Human support handoff with context.

**Gate:** better task completion and relevance, not just click-through; guardrail metrics include opt-outs, complaints, wrong recommendations and repeated interruptions.

### Phase 4 — Fully coordinated commerce

- Canonical order and order-item records.
- Per-merchant fulfilments for multi-shop orders.
- Inventory reservations and seller acceptance.
- Mobile money/card payment orchestration and reconciliation.
- Independent rider/3PL dispatch, tracking and proof of delivery.
- Returns, refunds, disputes and customer care.

**Gate:** all money reconciles, all state transitions are auditable, failed paths have owners and recovery, stock is not oversold, and partner SLAs are observable.

### Phase 5 — Agent interoperability and network optimisation

- Publish stable, authenticated commerce APIs.
- Evaluate UCP/ACP compatibility and external agent discovery.
- Add A2A only where agents operated by independent parties need peer task delegation.
- Use MCP for controlled tool access, not as the source-of-truth commerce protocol.
- Optimise route density, merchant response, demand/supply matching and customer lifetime value only after reliable transaction signals exist.

**Gate:** security review, interoperability tests, commercial approval and measurable incremental value.

---

## 9. Measurement: prove that the virtual team works

Measure outcomes at the level of the customer, shop and network:

### Customer
- time to suitable product;
- search-to-enquiry and search-to-order conversion;
- percentage of recommendations with verified availability;
- total price accuracy;
- repeat purchase and customer-reported usefulness;
- complaint and return resolution time;
- notification usefulness, opt-out and complaint rates.

### Merchant
- median enquiry response time;
- seller acceptance and preparation time;
- listing completeness and factual correction rate;
- hours of administrative work saved (measured, not assumed);
- recovered enquiries and completed sales;
- stockout and cancellation rate;
- incremental gross margin after delivery and AI costs.

### Network
- order-to-delivery time;
- cost per completed delivery;
- rider net earnings per active hour;
- route utilisation and batching efficiency;
- failed delivery and reverse-logistics rate;
- payment reconciliation exceptions;
- contribution margin per completed order.

Run controlled experiments when practical. Compare the agent-assisted workflow against the existing workflow. Do not optimise opens/clicks at the expense of actual customer outcomes. Attribute incremental benefit conservatively and report confidence intervals.

---

## 10. Immediate recommendations

1. Treat the **customer agent + shop operating team + Mudaala coordination layer** as one product architecture.
2. Reuse the existing 40-module registry; map this proposal onto MCI-01 through MCI-40 instead of creating a second competing module catalogue.
3. Expand the current architecture constitution with a dedicated agentic-commerce section only after this research is reviewed.
4. Start with a shared task queue and three merchant capabilities: enquiry response, catalogue improvement and actionable shop analytics.
5. Build customer context from explicit preferences and existing first-party events; do not claim predictive digital twins until the data and experiments support them.
6. Build notification decisioning on the existing lifecycle and push-delivery controls; do not create another notification system.
7. Make the transaction domain authoritative before autonomous checkout or external agent integration.
8. Keep agents advisory/approval-based for prices, stock, promotions, payment, refunds, policy and customer promises.
9. Use UCP/A2A/MCP as interoperability references, not as a reason to adopt beta protocols prematurely.
10. Make time saved, completed transactions, customer trust and merchant contribution margin the measures of success.

## 11. Existing repository findings and boundaries

Inspected against `main` at `3f527e349a75a24a6bd3ce772d55ab798f748186`:

- `README.md` describes the current product as a digital shop identity/public catalogue where buyers discover products and contact owners by phone or WhatsApp. It explicitly says there is no in-app checkout, payment, escrow, delivery dispatch or in-app chat.
- `docs/COMMERCE_INTELLIGENCE_ARCHITECTURE.md` already defines a proposed shared intelligence foundation, privacy, trust, model gateway, event envelope, outbox, idempotency and bounded modules. It is marked documentation-only/proposed.
- `docs/COMMERCE_INTELLIGENCE_40_MODULES.md` already defines 40 proposed capabilities, including personalisation, preference learning, intent prediction, customer support, retention, listing enrichment, inventory, demand forecasting, pricing, merchant analytics and growth coaching. These are not all implemented.
- `WHATSAPP_MERCHANT_ASSISTANT_PLAN.md` describes a proposed shared merchant assistant and explicitly requires secure sender linking, reuse of listing validation and merchant confirmation. It says the secure inbound webhook foundation merged in PR #452, while sender linking and product publishing remain future work at the time of that document.
- `src/lib/notification-policy.ts` implements lifecycle filters and push retry selection.
- `src/lib/notification-links.ts` constrains notification action destinations to same-origin approved paths.
- `src/lib/push-delivery.ts` implements claimed push attempts, bounded retries and invalid subscription cleanup.
- `wrangler.jsonc` declares the rate-limit Durable Object, Hyperdrive, a 15-minute cron and observability; no Queue binding is declared in the inspected file.

These observations are a repository snapshot, not a claim that every file remains unchanged after this baseline. Re-audit before implementation. No production state was modified for this research branch.

---

## Sources and further reading

### Primary research and standards
1. Columbia Business School, *Customer Digital Twins in the Field: Cross-Sell Micro-Personalization at Scale* (working paper, 4 September 2026): https://business.columbia.edu/faculty/research/customer-digital-twins-field-cross-sell-micro-personalization-scale
2. Google Developers Blog, *Under the Hood: Universal Commerce Protocol* (11 January 2026): https://developers.googleblog.com/under-the-hood-universal-commerce-protocol-ucp/
3. Google for Developers, UCP overview and integration requirements: https://developers.google.com/merchant/ucp/
4. Google for Developers, UCP native checkout overview: https://developers.google.com/merchant/ucp/guides/overview/native-checkout
5. Google for Developers, UCP MCP transport (explicitly early access/beta): https://developers.google.com/merchant/ucp/guides/overview/mcp-transport
6. Google Cloud, A2A protocol and task lifecycle: https://docs.cloud.google.com/agent-registry/a2a-protocol
7. Google Developers Blog, multi-agent team with ADK and A2A: https://developers.googleblog.com/en/build-cross-language-multi-agent-team-with-google-agent-development-kit-and-a2a/

### Customer intelligence and engagement
8. Klaviyo Help Center, predictive CLV dashboard requirements (updated October 2026): https://help.klaviyo.com/hc/en-us/articles/17797912816795
9. Klaviyo Help Center, predictive analytics definitions and model caveats: https://help.klaviyo.com/hc/en-us/articles/360020919731
10. Braze documentation, frequency capping: https://www.braze.com/docs/user_guide/messaging/messaging_fundamentals/frequency_capping
11. Braze documentation, intelligent timing: https://braze.com/docs/user_guide/brazeai/intelligence_suite/intelligent_timing

### Uganda and African commerce operations
12. YellowBIRD, e-commerce logistics and Market by MoMo partnership claims: https://yellowbird.mobi/services/ecommerce-logistics
13. YellowBIRD, logistics and consolidated shipping: https://yellowbird.mobi/logistics
14. Jumia Uganda VendorHub, seller operations and support: https://vendorhub.jumia.ug/
15. Jumia Group, logistics partner network: https://group.jumia.com/business/logistics
16. French Chamber of Commerce in Uganda, Jumia Uganda fulfilment operations visit (2026): https://www.frenchchamber.ug/news/news-detail/news/fccu-members-explore-the-operations-behind-jumia-ugandas-e-commerce-success.html

### Law and platform reliability
17. Uganda Data Protection and Privacy Act 2019 (consolidated text): https://ulii.org/en/akn/ug/act/2019/9/eng%402023-12-31
18. Cloudflare Queues, dead-letter queue behaviour (updated October 2026): https://developers.cloudflare.com/queues/configuration/dead-letter-queues/

**Research limitations:** Several commercial case studies and platform feature descriptions are vendor-published. Treat reported performance gains as hypotheses, not Mudaala forecasts. The customer digital-twin field paper is a working paper in financial services, not a controlled Mudaala or African retail deployment. UCP's MCP transport is documented as beta/early access. Uganda legal requirements need qualified local review before implementation.
