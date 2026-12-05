# Mudaala Uganda Payment Model & Provider Due Diligence

**Status:** Discovery and design specification; not approval to initiate, receive or hold funds  
**Scope:** Future optional payment initiation and hosted checkout for Mudaala merchants.

## 1. Product boundary

Mudaala's core value remains merchant identity, catalogue/showroom, discovery and buyer-to-seller connection. It is not necessary to become a payment processor to help buyers and sellers find one another.

Keep these models distinct:

| Model | Mudaala's role | Required review |
|---|---|---|
| Direct merchant contact | Connects buyer and merchant; parties arrange payment directly | Clear user guidance, impersonation/scam controls and no false paid status |
| Merchant-directed payment details | Displays merchant-controlled payment instructions | Verify beneficiary ownership/consent, change notifications, clear responsibility and fraud support |
| Hosted PSP checkout/payment request | Integrates a third-party provider to initiate/confirm payments | Legal classification, PSP contract, API security, webhook integrity, reconciliation and consumer support |
| Aggregation or money movement | Mudaala receives/routes/holds/settles funds or controls payout | Separate legal/licensing, safeguarding, ledger, AML/KYC, consumer protection and operational programme |

Do not describe a buyer's payment to a merchant as a Mudaala payment unless Mudaala can verify it through the contracted provider and its operational role supports that claim.

## 2. Uganda regulatory gate

The National Payment Systems Act, 2020:
- Defines an aggregator as a provider facilitating electronic receipt and payment for goods and services.
- Defines payment service and payment system roles broadly around transfer of monetary value.
- Section 6 prohibits offering a payment service, operating a payment system or issuing a payment instrument without the applicable Bank of Uganda licence.

The National Payment Systems Regulations, 2021 distinguish payment-system-operator, payment-service-provider and payment-instrument-issuer licensing categories. Their third-party-system classes include aggregator, integrator and gateway models. The Bank of Uganda's current oversight page also lists its Revised NPS Oversight Framework (2025) and Corporate Governance Guidelines (2026) for licensed non-bank PSPs, PSOs and payment-instrument issuers; due diligence should check the current version of these instruments rather than relying only on the original Act and 2021 Regulations.

**Decision:** Before any Mudaala flow accepts, aggregates, initiates, routes, holds, settles, or otherwise controls customer funds, obtain a written Uganda-qualified regulatory classification of the exact flow, contracts, merchant model, fund custody and settlement path. Do not infer exemption merely because a licensed provider processes the final transfer.

Official references:
- NPS Act: https://ulii.org/en/akn/ug/act/2020/15/eng%402023-12-31
- NPS Regulations 2021: https://ulii.org/en/akn/ug/act/si/2021/18/eng%402021-03-05
- BoU supervised-provider directory, Revised Oversight Framework (2025) and Corporate Governance Guidelines (2026): https://bou.or.ug/financial_infrastructure_innovation
- BoU Revised NPS Oversight Framework (2025): https://bou.or.ug/uploads/Revised_BOU_National_Payment_Systems_Oversight_Framework_2025_698b3e9745.pdf
- BoU licensing FAQs: https://bou.or.ug/uploads/Frequently_asked_Questions_on_the_NPS_ACT_2020_and_the_NPS_Regulations_2021_5818aec7f5.pdf

## 3. Provider discovery starting point

The Bank of Uganda's supervised-provider directory (checked 2026-11-27) currently lists, among others:

| Legal entity | Directory authorisations/classes shown |
|---|---|
| Airtel Mobile Commerce Uganda Limited | Payment Service Provider and Payment System Operator; Class A (Large Electronic Money Issuer) and Class A (Large Funds Transfer) |
| MTN Mobile Money Uganda Limited | Payment System Operator and Payment Service Provider; Class A (Large Funds Transfer) and Class A (Large Electronic Money Issuer) |
| Micropay Uganda Limited | Payment System Operator and Payment Service Provider; Class A (Small Funds Transfer) and Class A (Small Electronic Money Issuer) |

The directory is a starting point, not an endorsement, integration recommendation or proof that a specific API, sub-merchant arrangement or settlement contract fits Mudaala's intended role. At contracting time, verify:
- Exact legal entity and current licence/authorisation.
- Permitted licence class and approved service scope.
- Merchant onboarding, KYC and eligibility.
- Collections, disbursement, refund, dispute and reversal rights.
- Settlement account ownership, settlement timelines and custody of funds.
- API security, webhook signing, idempotency and event replay semantics.
- Availability, support escalation, incident notices and service-level terms.
- Fees, minimums, reconciliation reports and transaction limits.
- Data protection, subprocessors, data location and retention.
- Contract restrictions on aggregators, platforms, sub-merchants and third-party integrations.

### MTN Mobile Money discovery

MTN Uganda publicly describes an Open API with a sandbox and products including collections, disbursements, transaction status and account-holder validation. Its public system rules state that service providers, integrators and aggregators must submit KYC documents for contracting and meet applicable regulatory requirements.

Sources:
- MTN Open API: https://www.mtn.co.ug/helppersonal/mtn-open-api/
- MTN Mobile Money system rules: https://www.mtn.co.ug/mtn-mobile-money-payment-system-rules/

This does not establish that Mudaala qualifies for direct integration or that the desired flow is permitted. Confirm with MTN and qualified counsel.

## 4. Preferred technical pattern if approved

Use a hosted or provider-controlled payment experience where possible. Mudaala should not collect or store raw card numbers, CVV or PINs.

### Internal payment attempt record
Fields should include:
- Internal immutable payment-attempt ID.
- Merchant/business ID and order/reference ID.
- Amount in integer minor units and ISO currency.
- Provider and provider merchant account reference.
- Idempotency key and request fingerprint.
- Current state, state version and timestamps.
- Provider transaction/event references.
- Refund/dispute/reversal state where supported.

Never accept the amount, currency, merchant beneficiary or order identity from a client callback as authoritative.

### State machine
Use explicit transitions such as:
`CREATED → PENDING → AUTHORIZED → CAPTURED/PAID`
with terminal/exception states such as `FAILED`, `EXPIRED`, `CANCELLED`, `REFUNDED`, `DISPUTED`, `REVERSED`.

Only the provider's authenticated server event or a verified server-side status check may move a payment to a confirmed paid state. A browser redirect, screenshot, SMS text, merchant statement or client-side success message is not payment evidence.

### Webhook processing
1. Verify signature and expected provider identity.
2. Verify timestamp/replay window and event ID.
3. Persist the event to a durable inbox before applying business effects.
4. Enforce a unique idempotency constraint.
5. Apply a valid state transition transactionally.
6. Emit a durable outbox event for fulfilment/notification.
7. Reconcile provider reports against internal attempts and settlement.
8. Alert on gaps, duplicate charges, unknown events, amount/currency mismatches or late reversals.

Never let duplicate webhooks fulfil twice. Never let an out-of-order event move a terminal state backwards.

## 5. Fraud and user psychology

- Teach buyers to verify the beneficiary name and amount before confirming.
- Explicitly tell buyers not to share PINs or OTPs with sellers, couriers or support agents.
- Make it obvious when the payment leaves Mudaala and is handled by the provider.
- Never show a generic “Mudaala verified payment” label unless the provider confirms it.
- Notify merchants about beneficiary/payment destination changes and apply step-up/hold periods.
- Detect suspicious payment-request bursts, unusual destination changes and repeated failed collections.
- Provide a safe support/dispute entry point without promising that Mudaala can reverse a provider transfer it does not control.

## 6. Deferred scope

Do not implement the following under a normal checkout feature:
- Mudaala wallet or stored value.
- Escrow, pooled funds or balance custody.
- Split settlement or automated payout to multiple recipients.
- Lending, credit or merchant cash advance.
- Cross-border remittance.
- Mudaala-issued payment instruments.

Each requires separate legal classification, licensing/partner structure, safeguarding, ledger, reconciliation, fraud and operational design.

## 7. Acceptance gates

- Written product-flow and regulatory classification.
- Provider licence and contract due diligence.
- Sandbox integration and threat model.
- Verified webhook signature and replay protection.
- Atomic idempotent payment state transitions.
- Amount/currency/merchant/order validation.
- Reconciliation and exception operations.
- Refund/dispute/reversal workflows.
- Consumer-facing disclosures and support responsibilities.
- PCI scope review with provider and qualified assessor where card payments are involved.

No real-money capability should be activated until these gates are passed.

## 8. References

- PCI Security Standards Council: https://www.pcisecuritystandards.org/
- OWASP API Security Top 10: https://owasp.org/API-Security/
- NIST Cybersecurity Framework: https://www.nist.gov/cyberframework
