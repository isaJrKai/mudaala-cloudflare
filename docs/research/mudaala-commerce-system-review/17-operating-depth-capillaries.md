# Mudaala Operating Depth — Domain Capillaries, Decisions and Evidence

**Date:** 12 December 2026  
**Status:** Operating model and research standard. This document is not a claim that every domain is implemented, adopted or commercially validated.

## 1. Why depth needs capillaries

A domain heading such as *agriculture*, *construction*, *hospitality* or *retail* is only a label. It does not explain the work people are trying to complete.

Real operating depth lives in the small but consequential details between the headline steps:

- which person is authorised to make a promise;
- exactly what item, service, batch, room, material or job is being discussed;
- the unit and specification the parties understand;
- whether a figure is quoted, agreed, delivered, counted, paid or merely reported;
- when an offer or price expires;
- who takes custody at each hand-off;
- what happens when quantity, quality, time or price differs from the agreement;
- what evidence is kept and who is allowed to see it;
- how a mistake is corrected without erasing the original event.

These are the **capillaries**. They are not optional detail for a later enterprise edition. They are where daily trust is won or lost. A shop that records “10 bags” without recording the bag size may not know how many kilograms it has. A contractor who orders “cement” without grade, package, quantity and delivery site may receive the wrong material. A hotel that treats a room type as an individual room can overbook capacity. A buyer who taps WhatsApp has expressed an intention to contact a merchant; Mudaala must not call that a completed conversation or a sale.

Mudaala should go deep only where it can identify the job, the responsible party, the authoritative record, the decision rule, the exception and the evidence that proves the outcome. More screens, fields, charts or AI agents do not create depth by themselves.

## 2. The capillary contract

Every workflow Mudaala considers for implementation must be mapped through the following layers. An unresolved layer is an explicit unknown, not an invitation for the software to invent an answer.

| Layer | Questions to answer | Why it matters |
|---|---|---|
| Purpose and outcome | What work is being completed? Who benefits? What failure or waste is being reduced? | Prevents feature building without a user problem. |
| Actor and authority | Who initiates, owns, approves, performs, receives, checks, cancels or disputes? What delegation is permitted? | Prevents the wrong account or staff member from making a commitment. |
| Real-world object | What exactly is traded, moved, made, booked, serviced or inspected? What is its stable identity? | Prevents “product”, “job” or “booking” from becoming ambiguous buckets. |
| Specification | What attributes, grade, model, variant, condition, location, date or capacity distinguish it? | Prevents a broad name from standing in for a complete specification. |
| Quantity and units | What is counted? Which unit is primary? Are pack sizes or conversions explicit and verified? | Prevents a mathematically valid but physically meaningless balance. |
| Commercial terms | Which currency, price basis, tax/fee, minimum, validity period, payment terms, cancellation rule or warranty applies? | Separates a price indication from an enforceable agreement. |
| Lifecycle and state | What may happen next? Who may make the transition? What is irreversible? | Makes the work predictable, resumable and auditable. |
| Handoffs and custody | Who has the goods, information, money, key, room, vehicle or responsibility now? What proves transfer? | Makes partial fulfilment and disputes understandable. |
| Evidence and provenance | Who asserted a fact, when, from which source, and has it been independently verified? | Prevents generated or self-reported claims from becoming proof. |
| Exception and remedy | What if the quantity is short, item damaged, person late, customer absent, payment reversed or provider offline? | Real operations continue when the happy path fails. |
| Economics | Who carries costs, working capital, loss, delay, risk and service fees? | Keeps a workflow commercially realistic. |
| Privacy and governance | Who can see the record? What is retained? What legal or professional boundary applies? | Protects people and prevents Mudaala taking authority it does not have. |
| Feedback and outcome | What happened after the record was created? What denominator makes the result meaningful? | Makes intelligence learn from outcomes instead of clicks alone. |

### A rule for every field

A field is justified only when it supports a decision, control, handoff, calculation, evidence requirement or later reconciliation. For each field, document:

1. who provides it;
2. whether it is required, optional or conditionally required;
3. the valid type, unit, range or vocabulary;
4. when it becomes immutable;
5. who can correct it and how the correction is recorded;
6. which view or calculation consumes it;
7. what happens when it is unknown.

Do not collect a field because a large ERP usually has it. Do not infer one field from another unless the conversion is explicit, valid for the product and visible to the actor.

## 3. The shared commercial spine

The following concepts can connect domains, but their meaning must remain typed. A shared label must not flatten different lifecycles.

### Parties and authority

- **Person:** an individual who may act in different roles.
- **Business or organisation:** the commercial party, not merely the current login.
- **Membership/delegation:** which person can act for which organisation, over which resources and actions, for what period.
- **Counterparty:** the other party to a specific enquiry, agreement, sale, purchase or service.
- **Custodian/operator:** the person or organisation responsible for goods, keys, premises, transport or execution at a particular stage.

The current Mudaala runtime ownership model must not silently become staff-level business authority. Business identity, account identity and permission to act for a business are separate decisions.

### Offer, item and specification

- **Product identity:** the thing a business recognises internally.
- **Variant:** a specified version that can change price, availability, size, colour, grade or compatibility.
- **Listing/offer:** a public invitation to buy, sell, source or enquire; it is not automatically the stock record.
- **Supplier catalogue item:** a private upstream offer and not automatically public retail inventory.
- **Service offering:** a defined activity, capacity or outcome; it is not a stocked physical item.
- **Presentation:** showroom, collection, photo or channel representation; it must not become a competing source of product truth.

For any mapping, record the relationship and its owner. Never silently link records by matching names or SKUs.

### Quantity, unit and condition

A quantity is incomplete without its unit and context. Record the unit used for the actual movement or line item. A pack, carton, tray, sack, kilogram, litre, metre, room-night, labour-hour and trip are not interchangeable.

A conversion must identify:
- source and destination units;
- exact ratio and who supplied or approved it;
- effective date and product/pack definition;
- whether it is exact, estimated or variable;
- whether the conversion applies to historic records or only future activity.

For variable pack sizes, mixed grades, partial bags or cut lengths, preserve the observed measurement. Do not replace it with an assumed standard.

Condition is a separate dimension from quantity. Available, reserved, damaged, expired, returned, quarantined, consumed and disposed stock must not be represented by one ambiguous “quantity” if the business needs to distinguish them.

### Commercial commitment and outcome

Do not treat these as synonyms:

- enquiry or request;
- indicative price;
- quote/version;
- accepted terms;
- order or reservation;
- fulfilment or service execution;
- sale/invoice;
- payment attempt;
- provider-confirmed payment;
- receipt or delivery acknowledgement;
- return, reversal, refund or dispute.

A seller-recorded sale is a seller's record. A buyer confirmation is a buyer's statement about receipt. A payment status requires evidence from the relevant provider or a clearly labelled seller-entered proof. A message delivery receipt is not proof that the recipient read or accepted the message.

### Evidence envelope

Every consequential event should retain, where relevant:
- immutable event ID;
- actor and authority at the time;
- business and resource owner;
- event type and state transition;
- event/effective time and recorded time;
- source channel;
- referenced object and snapshot of terms/specification;
- quantity and unit;
- reason or exception code;
- evidence reference and verification status;
- idempotency/retry reference;
- correction or reversal link.

Sensitive evidence must be purpose-limited. Do not put tokens, one-time codes, private buyer keys, signed URLs or unnecessary personal details into audit messages.

## 4. Retail and wholesale: from discovery to repeat trade

**Purpose:** help a buyer find the right seller and help a merchant fulfil a real request without confusing catalogue presence with available stock or a contact tap with a transaction.

### Capillary map

| Capillary | Specific detail to model or verify | Operational reason |
|---|---|---|
| Product identity | Merchant-owned internal name, SKU, maker/brand, category, model and owner | Two similar names can refer to different goods. |
| Variant and fit | Size, colour, material, grade, compatibility, pack size and variant photo | Prevents enquiry for one option being fulfilled with another. |
| Public offer | Offer/request type, price or “ask seller”, currency, per-unit basis, condition, availability and freshness | Makes comparison honest and keeps stale terms visible. |
| Stock item | Stock unit, on-hand amount, reorder threshold, tracking policy and archive state | Maintains the merchant's private operating record. |
| Opening balance | Physical count, date, counting actor and starting movement | Gives the ledger a defensible beginning. |
| Supplier sourcing | Supplier identity, agreed product, unit, pack increment, minimum order, price validity and payment terms | Prevents a suggestion from turning into an assumed purchase. |
| Replenishment | Trigger, candidate supplier, requested pack count, approval, quote and later receipt | Separates recommendation from order and delivery. |
| Sale | Channel, time, line snapshots, quantities, price, cost-known status, currency and enquiry attribution | Preserves a truthful business record. |
| Handover | Pickup/delivery, recipient, condition, short quantity, collection time and proof | Explains what was actually handed over. |
| Return | Original sale/line, quantity, condition, resalable status and reason | Prevents damaged returns from silently increasing sellable stock. |
| Dispute | What was promised, what was delivered, evidence from each side and resolution | Keeps disagreement from rewriting the original event. |
| Repeat trade | Repeat item, interval, supplier/customer relationship and actual completed outcome | Supports replenishment intelligence without over-messaging. |

### Retail stock event distinctions

- **Opening:** first recorded physical quantity. It is the start of the ledger, not a restock from a known supplier.
- **Restock:** additional units actually received. Supplier, delivery note or receipt may be recorded when available.
- **Sale:** units leave the tracked balance as part of a completed seller-recorded sale.
- **Return:** goods physically returned. Add back only the amount explicitly assessed as resalable; damaged/expired returns belong in a separate condition/loss path.
- **Damage/loss:** goods are no longer saleable or physically present. Record what happened and remove from available stock.
- **Physical count adjustment:** reconciles the software balance to a new observed count. It is not a correction of an old data-entry mistake.
- **Correction:** compensates for an incorrect earlier entry; it must retain the old entry and point to the correction reason.
- **Void/reversal:** a completed sale entered in error is marked void and the original sale movements are reversed once. It does not assert that a real-world payment has been refunded.

**Why the distinctions matter:** the same final balance can result from very different business events. A business needs to know whether an extra two items came from a delivery, a customer return or a counting correction. An aggregate balance alone cannot explain those causes.

### Replenishment decision details

A stock threshold is a signal, not a purchase order. A restock recommendation should consider:
- current count and when it was counted;
- observed demand over a stated window;
- supplier's stated availability and when it was last checked;
- accepted partnership scope;
- minimum and pack increment;
- unit compatibility;
- lead time and expected cash requirement;
- retailer's chosen target stock or coverage period.

If any required fact is missing, show it as unknown and explain what the retailer must verify. Never fabricate supplier availability, place an order, message a supplier or spend money from a recommendation-only capability.

## 5. Agriculture and food value chains

**Purpose:** coordinate uncertain, seasonal and perishable supply so buyers can distinguish expected production from harvested, graded, stored and deliverable supply.

### Actors and authority
Farmer/producer, farm manager, cooperative/group, aggregator, input supplier, extension or quality officer, warehouse operator, transporter, processor, wholesaler, institutional buyer and regulator may each assert different facts. The producer owns production assertions; an authorised grader owns an inspection result; a warehouse operator owns its custody event; the buyer owns its receipt/acceptance statement.

### Capillary map

| Capillary | Detail | Reason and purpose |
|---|---|---|
| Production source | Farm/producer identity, locality at an appropriate privacy precision, plot or production unit, crop/livestock/fish type | Identifies where the supply originates without exposing a private home coordinate. |
| Season and cycle | Planting/stocking date, expected harvest window, crop cycle, source and confidence | Separates forecast from actual harvest. |
| Expected quantity | Unit, estimate range, method, date and owner | Avoids selling a forecast as available goods. |
| Harvest/collection lot | Stable lot ID, date, crop, source and quantity | Supports traceability and aggregation. |
| Quality and grade | Grade standard, moisture/size/variety, inspector, method, sample and result | Makes “good quality” a specific, disputable claim. |
| Post-harvest condition | Drying, cleaning, cooling, sorting, packaging, contamination, spoilage and handling | Explains quality loss and safe handling. |
| Aggregation | Each contributing lot, merged quantity, mixing permission and traceability link | Prevents a pooled quantity from losing its origin. |
| Measurement | Scale, tare, net weight, bag/box size, moisture adjustment, calibration and witness | Resolves disputes about weight and unit. |
| Storage | Facility, bin/stack, batch, intake/outtake, temperature/humidity where relevant, fumigation and losses | Keeps stored quantity and condition credible. |
| Procurement | Buyer specification, target quantity, quote, price basis, delivery window, minimum grade and contract terms | Turns a buyer need into a clear purchase commitment. |
| Transport | Vehicle/capacity, loading, seal, dispatch, custody handoff, route exceptions and delivery evidence | Tracks perishable goods and quantity losses. |
| Receipt | Actual weight, rejected quantity, reason, grade at arrival and acceptance actor | Distinguishes dispatched quantity from accepted quantity. |
| Settlement | Agreed price basis, quality deductions, transport charges, advances, amount due and payment evidence | Makes producer proceeds reconcilable without treating gross value as cash received. |
| Exception | Short delivery, delayed harvest, crop failure, quality rejection, moisture variance, spoilage, weather and partial fulfilment | Reflects the realities that determine actual supply. |

### Special safeguards
- Do not treat expected harvest as available stock.
- Never merge lots without preserving contributing lot references.
- Distinguish farm-gate, aggregation, wholesale and delivered price bases.
- A quality certificate must identify issuer, standard, sample and date; a seller-uploaded image is not certification.
- Preserve local units and the observed measurement; conversion to kilograms must show its basis.
- Do not claim food safety, origin certification or regulatory compliance unless the responsible authority's evidence is verified.

## 6. Construction and project materials

**Purpose:** make a material request, quote, delivery and site acceptance refer to the same specification and revision, reducing wrong-item, wrong-quantity and wrong-site errors.

### Capillary map

1. **Project identity:** project owner, authorised buyer, contractor, engineer, quantity surveyor, site and delivery access constraints.
2. **Work package:** scope, drawing/specification revision, programme stage and accountable approver.
3. **Bill of quantities:** line number, description, specification, measured quantity, unit, wastage basis and revision. A BoQ is not just a list of product names.
4. **Material identity:** grade/standard, manufacturer, model, size, strength, finish, compatibility, acceptable equivalent and evidence required.
5. **Supplier quote:** exact BoQ line reference, quantity, unit price, currency, taxes/fees, lead time, validity and substitution terms.
6. **Approval:** who can approve an alternative, budget variation or revised quote, and when the approval applies.
7. **Purchase commitment:** requested versus ordered quantity, delivery phases, deposit/credit terms, cancellation and late-delivery remedies.
8. **Dispatch:** source location, vehicle/capacity, loading quantity, waybill and dispatch condition.
9. **Site receipt:** site/zone, receiver, actual quantity, quality check, shortage, damage, photographs and rejection/acceptance.
10. **Site inventory:** received, stored, issued to work, returned unused, damaged, wasted or transferred to another site.
11. **Progress evidence:** work milestone, measurement, inspection, variation, sign-off and responsible professional.
12. **Commercial close:** approved variation, measured completion, invoice/claim, retention, payment and dispute record.

**Reason for this depth:** cement grade, aggregate size, steel diameter, timber treatment and delivery location are not decorative attributes. They can affect safety, cost and schedule. A generic “cement — 100 bags” record is not enough to promise a compliant supply.

### Boundaries
Mudaala should not calculate structural adequacy, certify design, replace professional inspection, approve engineering substitutions or infer building-code compliance. These decisions require the relevant qualified actor and jurisdiction-specific evidence.

## 7. Manufacturing and processing

**Purpose:** connect input consumption to finished output, yield, quality and traceability so a business can explain what it produced and what happened to each batch.

### Capillary map

- **Product definition:** finished-good specification, pack/size, recipe or bill of materials (BOM), approved revision and tolerances.
- **Input material:** supplier, raw-material lot, unit, received quantity, inspection status, expiry and storage condition.
- **Work order:** quantity target, start/end, responsible operator, equipment/line, shift and authorised revision.
- **Issue/consumption:** input lot and actual quantity consumed, substitutions, returns to store and wastage.
- **Transformation:** process step, parameter, duration, equipment, downtime, rework and operator record.
- **Yield:** planned versus actual output, by-product, scrap, moisture loss and variance reason.
- **Quality control:** inspection point, sample size, method, calibrated instrument, result, nonconformance and disposition.
- **Batch genealogy:** which input lots went into which finished batch and which customers received it.
- **Packaging/label:** pack size, label revision, date code, expiry/best-before, storage and handling instruction.
- **Finished inventory:** good, hold, rejected, rework, released and disposed quantities.
- **Recall/complaint:** affected batch, exposure scope, containment, customer notice, corrective action and closure evidence.

A recipe/BOM is versioned: old work orders retain the revision they used. Never silently apply today's recipe to yesterday's production.

**Reason for this depth:** input stock reducing is not proof of finished output. Without yield, scrap and quality outcomes, the business cannot explain margin, availability or a batch problem.

## 8. Hospitality, accommodation and food service

**Purpose:** coordinate scarce capacity and promised experiences without overbooking, exposing guest information or confusing a request with a confirmed reservation.

### Capillary map

- **Property identity and authority:** owner/operator, branch, staff roles, approved listing/contact and permitted guest-information access.
- **Sellable capacity:** room/unit/table type, exact capacity, accessible features, occupancy rules, maintenance blocks and sellable dates.
- **Rate plan:** currency, nightly/hourly basis, included services, occupancy, meal plan, taxes/fees, restrictions and valid period.
- **Availability:** calendar source, update time, booked/held/blocked/maintenance quantities and overbooking policy.
- **Enquiry:** guest requirements, arrival/departure, party size, special requests and contact consent.
- **Quote/reservation:** versioned price, expiry, cancellation terms, required deposit and acceptance actor.
- **Payment/deposit:** amount due, provider/reference, received/failed/refunded state and reconciliation. A deposit screenshot is not provider verification.
- **Pre-arrival:** identity/arrival information with strict access, special assistance and communication preferences.
- **Check-in:** guest/booking match, actual room/unit, time, custody of keys and outstanding issues.
- **Service operations:** housekeeping status, linen, room readiness, food orders, maintenance tickets and responsible worker.
- **Stay change:** extension, room move, cancellation, no-show, early departure, extra guest and price revision.
- **Check-out:** actual departure, inspection, minibar/service charges, damage claim, deposit reconciliation and receipt.
- **Feedback/dispute:** complaint, evidence, operator response, remedy and closure.

**Reason for this depth:** a booking for “double room” is not a reservation of a specific available room, and a room blocked for maintenance must not be sold. Guests' identity and stay details are private and should never be public catalogue data.

## 9. Transport, delivery and logistics

**Purpose:** coordinate the movement of goods or people and preserve responsibility at every custody handoff.

### Capillary map

- **Shipment request:** sender, recipient, pickup/drop-off, goods type, quantity, dimensions/weight, special handling and requested window.
- **Quote:** route, distance basis, carrier, price basis, extra stops, waiting time, fuel/surcharge and validity.
- **Capacity:** vehicle type, payload/volume, driver availability, restricted goods and route suitability.
- **Assignment:** authorised dispatcher, driver/carrier, vehicle, accepted job, start window and backup plan.
- **Pickup:** package count, condition, proof of identity/authority and pickup time.
- **Custody:** each handover, responsible carrier/person, location, time, quantity and seal/condition.
- **Tracking:** last known update, source, confidence and age; a stale GPS ping is not current presence.
- **Exception:** failed access, recipient unavailable, breakdown, delay, lost/damaged goods, diversion and partial delivery.
- **Delivery:** recipient and authority, delivered quantity, condition, timestamp, proof-of-delivery method and disputed items.
- **Return:** reason, new custody holder, reverse route and final disposition.
- **Carrier settlement:** agreed fee, wait/detour charges, proof of completion, deductions and payout status.

**Reason for this depth:** route completion does not prove the goods reached the correct recipient in acceptable condition. A delivery promise must expose the responsible actor and the evidence at each handoff.

## 10. Professional, trade and field services

**Purpose:** turn a vague request into a clear scope, agreed quote, scheduled capacity, deliverable and acceptance record.

### Capillary map

1. Service identity, category, location/coverage, licence or qualification claim and evidence.
2. Capacity: people, skills, tools, travel time, calendar, service radius and unavailable slots.
3. Request qualification: desired outcome, site context, quantities, urgency, constraints, photographs and customer consent.
4. Site visit/diagnosis: observer, date, findings, assumptions, unknowns and travel/inspection fee.
5. Scope: inclusions, exclusions, deliverables, materials, customer responsibilities and acceptance criteria.
6. Quote: version, labour/material/travel breakdown, tax/fee, validity, schedule, payment milestones and cancellation.
7. Acceptance: authorised customer, accepted version, timestamp and change-control rule.
8. Scheduling: appointment window, assigned worker, prerequisites and customer confirmation.
9. Execution: start/finish, work log, material use, safety checklist, delays, variations and evidence.
10. Deliverable: report, installed item, file, repair, training or other agreed output.
11. Acceptance: customer inspection, defects, punch list, revision or dispute.
12. Warranty/recurrence: coverage, exclusions, start/end, service history and claim handling.

A quote is not a job. A job is not complete until the agreed outcome and acceptance conditions are recorded. Appointments, packages and recurring maintenance have different lifecycles and should not be forced into a product-stock model.

**Reason for this depth:** services sell labour, expertise, capacity and outcomes rather than just objects. They need a separate domain contract while reusing identity, communication and evidence foundations.

## 11. Finance and commercial settlement

**Purpose:** help merchants understand the difference between value sold, money expected, money received, cash held, costs incurred and obligations outstanding. Mudaala must not accidentally become a wallet or payment custodian.

### Capillary map

- **Price basis:** unit, quantity, currency, discount, tax/fee, quote revision and effective period.
- **Sale record:** completed business transaction, channel, item snapshots, gross value and known/unknown cost.
- **Payment instruction:** who should pay whom, approved destination, reference and stated method.
- **Payment attempt:** initiated, pending, failed, cancelled, provider-confirmed, reversed or refunded, with authoritative provider reference.
- **Seller-reported payment:** amount/date/method and who entered it; explicitly separate from provider confirmation.
- **Receivable:** counterparty, original amount, due date, partial payments, write-off authority and dispute.
- **Payable:** supplier invoice/statement, due date, credit terms, deductions, returns and settlement evidence.
- **Cash reconciliation:** opening float, cash sale/expense, cash counted, variance, closing balance, responsible cashier and note.
- **Mobile-money reconciliation:** transaction reference, account/merchant destination, provider status, fees and settlement time; protect phone/transaction data.
- **Refund/reversal:** original payment reference, authorised reason, provider result and ledger effect.
- **Working capital:** stock purchase, stock age, supplier credit, customer credit, expiry risk and days outstanding.
- **Profit estimate:** sale price minus known cost snapshot; unknown cost stays unknown, and this is not a statutory accounting statement.

**Boundary:** the current product is seller-directed contact and record keeping, not payment processing. Before initiation, collection, aggregation, holding or settlement is implemented, obtain Uganda-specific legal classification and provider licence/contract due diligence. Never mark an order paid from a browser redirect, screenshot or unverified seller claim.

## 12. People, roles and delegated authority

**Purpose:** allow a business to work through multiple people without giving every staff member the owner's full authority.

Capillary decisions include:
- whether a login is a person, staff member, contractor or business owner;
- which businesses and branches the person acts for;
- permissions to view, create, edit, approve, void, export or administer;
- spending or discount limits and step-up approval thresholds;
- who can view buyer contact details, private supplier terms, costs and sales;
- shift handover, till/opening-float custody and closing reconciliation;
- staff departure, role expiry, lost device, session revocation and audit of prior actions.

Do not assume the account that created a business is the only future operator; do not implement broad staff permissions without a verified BusinessMembership authority model and negative cross-tenant tests.

## 13. Discovery, customer relationships and communication

**Purpose:** help a buyer move from a real need to a suitable merchant, and help the merchant respond without treating every signal as a sale or every event as a notification.

### Capillary map

- **Need/intention:** exact search words, category, required attributes, budget or availability constraints; distinguish stated needs from inferred preferences.
- **Candidate retrieval:** eligible active offers, geography, freshness, category and access rules.
- **Comparison:** equivalent units/specifications, price transparency, alternative matches and missing facts.
- **Exposure:** what item appeared, at what position, to which anonymous/consented context and how often, with deduplication.
- **Action:** detail view, save, follow, call tap, WhatsApp tap, share or enquiry; each event has its own meaning.
- **Contact handoff:** destination, consent, source channel and whether a message/call actually connected (usually outside Mudaala's evidence).
- **Enquiry:** listing, selected variant, buyer request, merchant owner, current status and response expectation.
- **Conversation:** sender, recipient, message delivery state, private visibility, attachments and moderation.
- **Quote/negotiation:** changing price/quantity/terms and accepted version.
- **Outcome:** no response, not suitable, quoted, accepted, sale recorded, delivered, cancelled or disputed.
- **Return visit:** voluntary follow/save/search behaviour and measured relevance outcome.

A view is not a unique buyer. A tap is not a connected call. A sent WhatsApp link is not a delivered or read message. A saved item is not a purchase. The system must preserve those distinctions in analytics and AI context.

## 14. Trust, quality, evidence and governance

**Purpose:** establish why a buyer or business should trust a claim, while making it possible to challenge, correct or remove harmful content fairly.

Capillaries:
- identity proof versus phone possession versus business legitimacy;
- who issued a credential, what scope it covers and when it expires;
- product quality claim versus independent inspection;
- seller assertion versus verified certificate;
- public review eligibility, evidence, moderation, response, appeal and fraud control;
- media provenance, rights, consent, metadata stripping, safe processing, quarantine and publication;
- complaint, report, warning, restriction, appeal, reinstatement and immutable audit trail;
- retention period, data minimisation, access log and lawful sharing;
- incident detection, containment authority, evidence preservation, recovery and customer communication.

A generated answer cannot certify its own truth. Verification badges and trust scores require a real process, named authority, published criteria, expiry and dispute path.

## 15. Intelligence: what should be predicted, and what must not be assumed

Mudaala intelligence should assist decisions at the capillaries where information is costly or fragmented:

- **Demand:** likely search intent, no-result clusters and seasonality, with date/category/area and sample limits.
- **Replenishment:** stockout risk and suggested quantity using stock freshness, actual sales, lead time, pack increments and working-capital constraints.
- **Supplier choice:** accepted partnership, terms, unit compatibility, observed service history and price validity—not unverified availability.
- **Quality:** missing evidence, overdue inspection or anomaly flags—not automated certification.
- **Fulfilment:** schedule conflict, late-risk and handoff gaps—not an invented delivery promise.
- **Cash planning:** expected receivables/payables and due dates—not a lender decision or guaranteed liquidity.
- **Customer response:** response queue prioritisation—not unsolicited bulk messaging.
- **Operations:** repeated count variance, high damage or stale records—not an accusation of fraud without evidence.

Every recommendation should show the source facts, date, calculation, uncertainty, missing information and next human decision. Consequential actions remain behind the authorised human's approval and an idempotent, scoped capability.

## 16. What Mudaala should implement first

Research sequence and implementation sequence are different. The first is understanding; the second follows demonstrated user friction, capability readiness and safety.

### Immediate: merchant records that already exist

1. Protect unit and inventory-tracking history.
2. Record multiple sale lines in one atomic transaction.
3. Distinguish restock, resalable return, damage/loss, physical count adjustment and entry correction.
4. Require a reason for non-routine movements.
5. Require a meaningful reason to void a sale; preserve the original and reverse tracked movements once.
6. Complete the real-phone workflow and reconcile app balance, movement history and export.
7. Observe how real merchants name units, count stock, record cash/mobile-money/WhatsApp/in-person sales and handle returns.

**Why first:** these records exist in the system already, and their meaning can be corrupted or incomplete during ordinary merchant work. No new infrastructure or payment custody is needed to make them useful.

### Next: product and offer truth

1. Decide explicit Listing/BusinessProduct/Variant links and same-owner constraints.
2. Define unit, currency, price and availability authority for each relationship.
3. Keep variant inventory visibly separate until it uses the canonical ledger.
4. Treat product photos and media as a provenance/permission/publishing lifecycle.
5. Test product search and browse against real buyer tasks and no-result recovery.

**Why next:** search, pricing and seller performance only become useful if product identity and availability agree across surfaces.

### Then: demand, relationships and notification quality

1. Measure meaningful exposure and action with clear denominators.
2. Use buyer-controlled saves/follows/interests appropriately in discovery.
3. Connect enquiries to quotes, recorded sales and outcomes without requiring every off-platform sale to have an enquiry.
4. Make notifications stateful work items; resolve them when the underlying issue is resolved.
5. Verify delivery separately from provider acceptance and user opening.

**Why:** relevance and follow-up should reduce buyer search and merchant missed work, not increase messages or page views.

### Then: wholesale trade pilot

Run one controlled supplier–retailer pilot before building order/fulfilment complexity. Validate accepted terms, current price, stock availability, pack size, minimum, partial supply, delivery/pickup, receipt, shortage, return and payment arrangements. Use both parties' independent evidence. Keep recommendation-only Hermes separate from trade commitment.

### Later: domain-specific operations

Prioritise agriculture/food, construction, manufacturing, hospitality, transport and services only after field studies identify a specific repeated workflow and accountable operating partners.

## 17. Evidence standard for calling a capillary complete

A capillary is complete only when all applicable points are demonstrated:

- **Purpose:** a named user problem and expected benefit.
- **Authority:** correct actor, tenant, delegation and denial tests.
- **Truth:** correct object, unit, currency, time and source-of-truth rules.
- **Lifecycle:** expected and forbidden transitions; duplicate/retry behaviour; cancellation and reversal.
- **Exceptions:** realistic partial, late, damaged, missing, disputed and offline cases.
- **Evidence:** immutable event, provenance, snapshots and safe retention.
- **Usability:** ordinary mobile flow, low-bandwidth behaviour, accessible labels and recovery after errors.
- **Operations:** monitoring, owner, runbook, support and rollback.
- **Outcome:** production use or a controlled pilot with a meaningful denominator and honest limitations.

A merged PR, a database table, a successful CI test or an AI-generated recommendation alone does not satisfy this standard.

## 18. Governance rule

Do not build a universal ERP, giant graph, finance engine, delivery network or agent swarm from this map. Do not add a menu item for each capillary. A single coherent workflow may use many backstage records, while the merchant sees only the next necessary choice.

Research does not authorise data collection, migration, external integrations or deployment. Every implementation must reuse existing authoritative records, state what it will not do, pass tenant/privacy/security checks and have a safe rollout plan.

**Depth is the ability to explain and evidence the real work from intent to outcome—including the small handoffs where things go wrong. Purpose chooses the capillary; evidence proves the work.**
