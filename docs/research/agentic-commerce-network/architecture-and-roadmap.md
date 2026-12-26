# Mudaala Agentic Commerce Network — Architecture and Roadmap

**Date:** 2026-12-26  
**Status:** Proposed architecture. Documentation only; no schema or production behavior changed.

## 1. Product definition

Mudaala is to become a **coordinated intelligence and execution network for commerce**.

- The buyer receives an intelligent representative for discovery, comparison, checkout, delivery and after-sales.
- The merchant receives a coordinated virtual operating team that helps run the shop.
- Independent riders/logistics partners receive fair, transparent work coordination.
- Mudaala coordinates the whole commercial lifecycle and protects the integrity of shared facts and transactions.

This is the agentic layer over the selected **Fully Coordinated Commerce** destination. The current discovery/contact marketplace remains supported during migration.

## 2. Architecture principles

1. One authoritative business record per fact.
2. Agents propose and execute only through owning domain services.
3. Customer and merchant are separate principals with separate private memories.
4. All actions are scoped, authorized, bounded, traceable and reversible where possible.
5. Use deterministic code for ownership, permissions, stock reservation, payment state, policy, financial ledger and transaction state.
6. Use ML/LLMs for language, extraction, classification, ranking, forecasting, summarization and recommendations where measured value exists.
7. Event-driven workflows trigger work; scheduled jobs are for reconciliation, expiry and digest generation—not the primary transaction bus.
8. Keep a human accountable for exceptions and high-impact decisions.
9. Build one shared runtime/context foundation, not a permanent agent process per customer/shop.
10. Optimize measured buyer, merchant and rider outcomes, not agent count or token volume.

## 3. Logical system

```text
Buyer experience ─────── Buyer agent / customer context
Merchant experience ──── Shop operating team
Rider experience ─────── Rider coordination assistant
Operations / care ────── Dispatch, exception and care assistants
                                  |
                      Agent orchestration / policy
                                  |
                  Identity, consent, scope, tool gateway
                                  |
            +---------------- Commerce domains ----------------+
            | Discovery | Catalogue | Inventory | Orders       |
            | Payments  | Fulfilment| Dispatch  | Returns      |
            | CRM       | Customer care | Merchant finance    |
            +--------------------------------------------------+
                                  |
                 Domain events + transactional outbox
                                  |
                Queue consumers / durable workflow tasks
                                  |
        Postgres truth | object storage | analytics | model gateway
                                  |
                 Audit, evaluation, cost and observability
```

The agent runtime should be a stateless or short-lived worker that loads authorized context for a task, invokes bounded tools, records results and exits. Persistent memory lives in the data layer, not in an agent's private hidden prompt history.

## 4. Principal and agent boundaries

### Buyer principal

The buyer controls:
- explicit preferences and budget constraints;
- saved products and shops;
- communication channels and marketing permissions;
- transaction authorization and purchase confirmation;
- use/correction/deletion of durable preferences, subject to transaction record retention obligations.

The buyer agent may:
- search and compare public/eligible catalogue data;
- explain price, delivery and return trade-offs;
- create a cart or checkout draft;
- request seller availability;
- propose an order and show total cost;
- track authorized transactions;
- prepare a support case.

It may not:
- place an order, spend money or change payment instructions without an explicit mandate;
- share private preferences with a seller without permission;
- fabricate availability, reviews, certification, delivery estimates or discounts;
- hide relevant alternatives because a seller paid for promotion.

### Merchant principal

The merchant controls:
- product facts, stock declarations, prices and promotion approval;
- shop service hours, preparation commitments and delivery preferences;
- customer communication within platform policy and consent;
- acceptance/rejection of orders where seller confirmation is required;
- campaign budgets, price floors and settlement instructions.

The shop team may:
- draft listings and responses;
- identify missing product information;
- prioritize enquiries and orders;
- summarize demand and sales;
- suggest restocking, price or promotion scenarios;
- coordinate eligible logistics offers;
- explain business performance.

It may not:
- invent stock, certifications, origin, warranty or product claims;
- change published price or stock without the merchant's authorized rule;
- message buyers outside allowed consent and platform policy;
- access other merchants' private analytics or customer relationships;
- purchase stock, commit marketing spend, refund, or move funds without explicit authorization.

### Mudaala principal

Mudaala owns platform-level coordination, not the merchant's inventory or rider's vehicle. It enforces:
- marketplace policies and safety;
- identity and permissions;
- transaction state and audit;
- fair ranking and ad labeling;
- delivery coordination and service standards;
- disputes, support and partner accountability.

## 5. Shared context and memory design

Use four distinct layers; do not collapse all data into a “memory blob.”

| Layer | Contents | Lifetime |
|---|---|---|
| Session context | Current task, query, temporary constraints, conversation state | Session or short TTL |
| Durable explicit preferences | Buyer- or merchant-declared settings and facts | Until corrected, revoked or expired |
| Derived state/features | Intent probabilities, category affinity, replenishment estimate, shop operational signals | Recomputed/decayed on policy |
| Authoritative records | Orders, payments, stock, messages, delivery proof, cases, consent and audit | Domain retention policy |

### Suggested memory record contract

```ts
type AgentMemory = {
  id: string
  principalType: "BUYER" | "MERCHANT" | "RIDER" | "PLATFORM"
  principalId: string
  tenantId?: string
  memoryType: "EXPLICIT" | "OBSERVED" | "INFERRED" | "SESSION"
  key: string
  value: unknown
  sourceEventIds: string[]
  purpose: string
  confidence?: number
  observedAt: string
  expiresAt?: string
  sensitivity: "PUBLIC" | "INTERNAL" | "PERSONAL" | "RESTRICTED"
  status: "ACTIVE" | "CORRECTED" | "SUPPRESSED" | "EXPIRED" | "DELETED"
  policyVersion: string
}
```

This is a conceptual contract, not a Prisma schema proposal ready to migrate. Validate data types, indexing, encryption, access paths, retention and deletion lineage before implementation.

### Memory rules

- Explicit facts outrank inferred preferences.
- New evidence can update or contradict an inference.
- Inferences decay; durable facts do not become permanent simply because an LLM repeated them.
- Store provenance and expiry at write time.
- Keep buyer and merchant memories separate.
- Only expose a minimal transaction-specific disclosure to the counterparty when needed and authorized.
- Never store credentials, payment secrets or sensitive traits.
- Give the user correction and deletion controls; preserve only records that must legally/operationally remain, with restricted access and clear retention rules.

## 6. Event architecture

### Domain event envelope

```ts
type CommerceEvent<T> = {
  eventId: string
  eventType: string
  schemaVersion: number
  occurredAt: string
  recordedAt: string
  actor: { type: "BUYER" | "MERCHANT" | "RIDER" | "SYSTEM"; id?: string }
  tenantId?: string
  subject: { type: string; id: string }
  purpose?: string
  consentRef?: string
  correlationId: string
  causationId?: string
  payload: T
}
```

Events must be generated by server-side domain actions. A browser click or model assertion is not proof of payment, sale, stock, pickup or delivery.

### Initial event families

**Customer journey**
- `search.performed`
- `product.viewed`
- `product.saved`
- `enquiry.created`
- `seller.response.sent`
- `checkout.started`
- `order.created`
- `order.cancelled`

**Merchant operations**
- `listing.draft.created`
- `listing.published`
- `stock.declared`
- `stock.low_signal`
- `seller.order.accepted`
- `seller.order.rejected`
- `fulfilment.ready`

**Payment and delivery**
- `payment.initiated`
- `payment.confirmed`
- `payment.failed`
- `delivery.quote.created`
- `delivery.assigned`
- `delivery.picked_up`
- `delivery.delayed`
- `delivery.completed`
- `delivery.failed`

**After-sales and relationship**
- `return.requested`
- `return.accepted`
- `refund.completed`
- `support.case.opened`
- `support.case.resolved`
- `feedback.submitted`
- `purchase.repeat_signal`

Events must be versioned, idempotent and tenant-scoped. Use transactional outbox for events that must not be lost between a database commit and asynchronous work. Use at-least-once delivery with idempotent consumers, bounded retries and dead-letter review; do not claim exactly-once delivery.

## 7. Shop operating team: one queue, ten capabilities

The shop's daily surface should be a prioritized work queue. Every task contains:

- what happened;
- why it matters now;
- recommended action;
- source facts and confidence;
- expected outcome or cost;
- required merchant approval;
- deadline/expiry;
- link to the authoritative record;
- status, owner and audit history.

### Prioritization

Use a transparent deterministic score as a starting baseline:

`priority = urgency × expected_value × confidence × reversibility_factor`

This is not a universal formula; calibrate with merchant interviews and outcome data. Do not let a model invent monetary impact. Separate emergency tasks (order exception) from optional growth suggestions.

### Capabilities and actions

| Capability | First useful release | Later autonomy |
|---|---|---|
| Sales | Draft replies and identify unanswered enquiries | Send approved templates within merchant rules |
| Customer care | Summarize history and unresolved issues | Resolve low-risk FAQ cases; escalate complaints |
| Merchandising | Draft listing content from supplied facts | Suggest media improvements and attribute completion |
| Inventory | Surface declared stock and inconsistencies | Suggest restock from confirmed sales and supplier data |
| Market research | Aggregate search gaps and demand | Forecast demand with calibrated intervals |
| Pricing | Calculate margin and comparable-price scenarios | Merchant-approved price bands only |
| Marketing | Draft campaigns and audience estimates | Launch within explicit budget and consent limits |
| Order coordination | Summarize orders and seller deadlines | Automate reminders; seller retains acceptance |
| Delivery | Compare eligible rider quotes and exceptions | Dispatch within approved service and fairness rules |
| Finance | Reconcile recorded sales/fees/settlements | Prepare, never autonomously release, payouts/refunds |

## 8. Notification decision engine

### Decision contract

```ts
type EngagementDecision = {
  recipientId: string
  triggerEventId: string
  purpose: "TRANSACTIONAL" | "SERVICE" | "MARKETING"
  decision: "SEND" | "DEFER" | "SUPPRESS" | "HUMAN_REVIEW"
  reasonCodes: string[]
  channel?: "IN_APP" | "PUSH" | "EMAIL" | "WHATSAPP" | "SMS"
  notBefore?: string
  expiresAt: string
  templateId?: string
  dedupeKey: string
  policyVersion: string
}
```

### Decision gates

1. Is the trigger authoritative and still current?
2. Is the recipient eligible and the purpose permitted?
3. Is the message useful for the recipient's current journey?
4. Has the issue already been resolved?
5. Is this duplicate or too frequent?
6. Are quiet hours/channel constraints respected?
7. Which permitted channel best matches urgency and content?
8. Can the message be grounded in authoritative data?
9. Is a human review needed?
10. What outcome will demonstrate usefulness?

### Important examples

- Order accepted / dispatched / delayed: transactional update, tied to order state.
- Saved item price change: only if the buyer opted in, the change is verified and still relevant.
- Replenishment: a prediction with uncertainty, never claim the customer is out of stock.
- New matching product: check current availability and price before sending.
- Merchant education: trigger from observed merchant task friction or capability use, not arbitrary time.
- Feedback: request after a real completed interaction; do not imply a sale/delivery that is not verified.

Marketing frequency caps must not suppress essential transactional notices. Quiet-hour and channel policies need explicit exceptions only for genuinely urgent service events.

## 9. Mudaala repository fit and gaps

### Verified existing foundations on inspected `main`

| Area | Existing evidence | Implication |
|---|---|---|
| Identity and shop tenancy | `User`, `BusinessProfile`, owner-scoped `Listing` | Reuse existing identity and shop ownership |
| Catalogue and discovery | `Listing`, saved products/searches, showrooms | Agent tools must query eligible catalogue services |
| Search demand | `ShopSearchTermDaily`, `MarketplaceSearchTermDaily` | Extend aggregates; do not expose raw searcher identities |
| Merchant activity | `MerchantGrowthEvent`, `ShopDailyAnalytics`, `ListingDailyAnalytics` | Reuse metric definitions and event idempotency |
| Enquiries | `Enquiry`, `EnquiryMessage`, inbox state | Sales and care agents can assist existing contact journey |
| Sales evidence | `Sale`, `SaleItem`, `SaleConfirmation`, `StockMovement` | Existing sales are merchant-recorded; don't equate them with complete checkout orders |
| Notifications | `Notification`, `PushSubscription`, lifecycle/dedupe/retry fields | Extend channel consent and decision policy after full audit |
| Background tasks | `WorkflowTask`, `WorkflowTaskEvent` | Evaluate for durable agent work; don't duplicate job queues |
| WhatsApp | `WHATSAPP_MERCHANT_ASSISTANT_PLAN.md` and secure webhook history | Build on account linking, message dedupe, draft and merchant confirmation design |

### Explicit gaps / unverified areas

The current README describes no in-app checkout, payment, delivery dispatch or in-app chat. The inspected schema did not show a full order/fulfilment/shipment/route/rider/return/refund domain. Confirm the entire current branch and live application before implementing; this is not a claim that no related code exists anywhere.

The inspected `wrangler.jsonc` has a 15-minute cron and rate-limit Durable Object binding but no Queue binding. Existing `WorkflowTask` tables provide durable task state but not a queue transport by themselves. Design event delivery and queue bindings deliberately.

The existing notification model shows push delivery lifecycle, but the inspected slice does not establish a complete unified consent-aware multi-channel decision engine. Audit email, WhatsApp and channel preference implementations before designing new models.

### Existing docs to reconcile, not replace

- `docs/COMMERCE_INTELLIGENCE_ARCHITECTURE.md`
- `docs/COMMERCE_INTELLIGENCE_40_MODULES.md`
- `WHATSAPP_MERCHANT_ASSISTANT_PLAN.md`

This package adds the customer/merchant agent relationship and operating model. It should later be reconciled into canonical architecture documents after technical review, not treated as an automatic replacement.

## 10. Recommended implementation sequence

### Stage 0 — audit and measurement baseline

- Audit current main, active branches, routes, schema, email/push/WhatsApp, task workflows and live product.
- Build capability map: implemented, partial, proposed, absent, deprecated.
- Instrument key journey events with definitions and consent.
- Interview merchants, buyers and riders; observe real shop work and message patterns.
- Define AI cost and latency budgets per active shop and per successful outcome.

**Exit:** current-state map, metric definitions, threat model and validated pilot cohort.

### Stage 1 — shared context and safe tool foundation

- Define principal/scope model and server-side tool gateway.
- Reuse existing identity, catalogue, enquiries, shop analytics and notifications.
- Add event/outbox patterns only where required by transactional workflows.
- Add model gateway with provider routing, structured outputs, timeouts, quotas, redaction and deterministic fallback.
- Create synthetic evaluation fixtures for Ugandan product language and merchant tasks.

**Exit:** agent can read permitted context and prepare a draft action, but cannot mutate critical records.

### Stage 2 — shop operating assistant (read and draft)

Prioritize merchant time savings:
- unanswered enquiry summaries and reply drafts;
- listing quality and missing information;
- daily shop summary and high-value work queue;
- search demand gaps and no-result insights;
- stock reminders from declared/confirmed data;
- merchant performance explanations with metric caveats.

Use the WhatsApp assistant only as a secure adapter; the Mudaala shop workspace remains canonical.

**Exit:** pilot merchants report measurable time saved and useful actions; no cross-shop data leakage; factual error and cost budgets pass.

### Stage 3 — customer intelligence and decisioned engagement

- Session-level intent and comparison assistance.
- Explicit preference capture and user-controlled memory.
- Notification decision engine with consent, suppression, quiet hours, frequency caps and outcomes.
- Email/push/in-app/WhatsApp routing based on actual channel support and user permissions.
- Saved-item price/restock and replenishment experiments with holdout groups.

**Exit:** improved buyer utility and conversion without increased complaint/opt-out rates or notification fatigue.

### Stage 4 — coordinated commerce and fulfilment agents

After order/payment/logistics domains are implemented:
- order acceptance and seller deadlines;
- inventory reservation and release;
- payment confirmation and reconciliation;
- independent rider quotes, offers and route batching;
- shipment status and proof of delivery;
- return/refund and customer care workflows.

Agents can prepare and coordinate actions, but transaction authority remains in domain services and explicit mandates.

**Exit:** end-to-end order lifecycle is auditable, recoverable and financially reconciled.

### Stage 5 — bounded autonomy and network effects

- Merchant-approved rules for routine replies, listing drafts and reminders.
- Predictive demand and replenishment where evidence is sufficient.
- Route batching and rider matching with fairness/safety constraints.
- Cross-shop discovery without cross-shop data leakage.
- External commerce protocol adapters when partner demand justifies them.

**Exit:** proven positive incremental value, reliable safety and economics, and clear rollback controls.

## 11. Pilot experiments

Run small, controlled pilots before general rollout.

| Experiment | Hypothesis | Treatment | Primary metric | Guardrail |
|---|---|---|---|---|
| Merchant reply assistant | Faster replies improve enquiry outcomes | Draft suggestions vs current workflow | Median response time; qualified enquiry conversion | Merchant edit rate; factual errors |
| Listing assistant | Better product facts improve discovery | Guided draft vs existing listing form | Listing completeness; relevant product views | False claims; publish correction rate |
| Demand gap insights | Search gaps help sellers add useful stock | Weekly shop-scoped aggregate insights | Newly listed matching supply | Privacy threshold; no unsupported demand claims |
| Customer comparison | Contextual comparison reduces search effort | Buyer-side comparison assistant | Time to suitable product; buyer satisfaction | Misleading comparison rate |
| Smart reminders | Event-based reminders outperform generic sends | Opt-in decisioned reminder vs holdout | Incremental purchase / saved-item return | Unsubscribe, complaint, suppression correctness |
| Shop daily queue | Prioritized tasks save owner time | One prioritized task queue | Self-reported and observed time saved | Task dismissal and irrelevant task rate |

Use randomized holdouts where feasible. Avoid measuring only clicks or message opens; they can reward attention capture without genuine utility.

## 12. Scorecard

**Buyer**
- time to suitable product;
- search-to-enquiry/order conversion;
- price/availability accuracy;
- seller response time;
- delivery reliability;
- return/dispute resolution time;
- repeat purchase and buyer satisfaction;
- notification opt-out/complaint rate.

**Merchant**
- owner hours saved per week;
- enquiry response time;
- listing completeness and stock accuracy;
- incremental confirmed sales (not attributed clicks);
- stockout and stale-listing rate;
- margin after promotions and fulfilment;
- merchant retention and willingness to pay for optional services.

**Rider**
- net earnings per active hour;
- paid distance vs total distance;
- pickup waiting time;
- jobs offered/accepted/completed;
- route detour and empty kilometres;
- failed delivery and dispute rate;
- workload and safety incidents.

**Platform**
- cost per useful agent task;
- AI spend per active merchant and completed transaction;
- p50/p95 agent latency;
- tool failure and fallback rate;
- cost per completed delivery;
- contribution margin per completed order;
- privacy/security incidents;
- agent action reversal and human escalation rates.

Establish baseline values before setting numeric targets.

## 13. Decisions still required before implementation

1. Which first pilot geography and merchant categories have enough buyer and seller density?
2. Which merchant tasks consume the most owner time today?
3. What is the approved data retention policy for buyer and merchant memory?
4. Which channel permissions and transactional/marketing distinctions are already represented in the code?
5. Which model provider(s) pass local-language, image, cost, privacy and latency evaluations?
6. Which workflow tasks are safe for automatic execution, and which require explicit merchant/buyer confirmation?
7. Which logistics partner/vehicle data can be obtained reliably for a real dispatch pilot?
8. Which external agent-commerce standard has a concrete partner/use case that justifies an adapter?

Do not block early read-only/draft pilots on answering every future commerce question. Do block high-impact automation until authorization, audit and recovery are proven.
