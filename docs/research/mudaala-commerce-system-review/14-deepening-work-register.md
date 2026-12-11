# Mudaala Deepening Work Register — Evidence and Dependencies

**Review date:** 11 December 2026  
**Scope:** Read-only review of main code, production aggregates, specifications, open PRs/issues and the Master Checklist. No app code, migration, production data or deployment changed.

## 1. How to read this register

**In main** means code exists, not that the real journey is proven. **Partial** means pieces are not fully connected. **Specification** means design only. **Open PR** means unmerged and possibly stale/conflicted. **Not observed** means no usable evidence in the 11 December snapshot, not proof the activity never happens. **Needs recheck** means historical issues must be compared with current live evidence.

## 2. Work register

| Workstream | Current foundation | What to deepen / proof |
|---|---|---|
| **Identity and tenant authority — P0** | User identity, owner-scoped APIs, one BusinessProfile per User, runtime role/RLS. Business/membership model is a plan, not in schema. | Route-to-actor/resource/action matrix; object/property authorization; sessions/recovery/CSRF; shared-device, staff and business switching. Prove two-tenant denial across APIs, exports, search, jobs, Telegram and admin. [#435](https://github.com/isaJrKai/mudaala-cloudflare/issues/435), [#450](https://github.com/isaJrKai/mudaala-cloudflare/pull/450). |
| **Media/content lifecycle — P0** | Signed upload, quarantine, moderation and public photo path exist. | Audit every ingress/publication/delete path; metadata removal, safe decode/re-encode, private originals, quotas, abandoned cleanup, replay and malicious-file tests. Prove no unmoderated object becomes public and no cross-user substitution. [#436](https://github.com/isaJrKai/mudaala-cloudflare/issues/436), [#504](https://github.com/isaJrKai/mudaala-cloudflare/pull/504). |
| **Recovery and operations — P0** | Telemetry and backup artefacts exist; restore evidence is incomplete. | Off-site logical backup, isolated DB + object restore, integrity checks, named alert delivery, runbooks, MFA, secret rotation and rollback rehearsal. Prove a restore and operator response. [#438](https://github.com/isaJrKai/mudaala-cloudflare/issues/438). |
| **Independent assurance — P1** | Security architecture and internal tests exist. | Prepare threat model/test accounts; commission independent ASVS/API/infrastructure assessment; retest critical/high findings. [#439](https://github.com/isaJrKai/mudaala-cloudflare/issues/439). |
| **Current reliability — P0/P1** | Some release and smoke checks pass; older issues report intermittent Browse and My Business failures. | Recheck #191 Browse, #209 My Business and #79 Worker CPU against current Worker telemetry and ordinary phones. Prove current causes fixed or not reproduced in a defined window. [#191](https://github.com/isaJrKai/mudaala-cloudflare/issues/191), [#209](https://github.com/isaJrKai/mudaala-cloudflare/issues/209), [#79](https://github.com/isaJrKai/mudaala-cloudflare/issues/79). |
| **Product/offer/variant/stock truth — P0/P1** | Listing, ListingVariant, BusinessProduct, StockMovement and Sale/SaleItem exist. Variant stock is not the ledger. | Guard unit edits and inventory-tracking changes; design explicit listing/variant→stock mapping; reconcile units/currency/price/availability; add returns/damage/corrections, multi-line sale UI and meaningful void reasons. Prove ledger reconciliation and atomic rollback. See [09](./09-merchant-operations-contract-audit.md). |
| **Catalogue meaning/presentation — P1** | Static taxonomy, category-aware form, showroom and variants. Draft #506 proposes typed attributes, price tiers, grammar and image roles. | Review #506 for duplicate data sources, unit/currency precision, variants, historical snapshots, service offerings and safe backfill. Prove buyers can compare like with like and seller facts remain consistent. [#506](https://github.com/isaJrKai/mudaala-cloudflare/pull/506). |
| **Search/discovery — P1** | Deterministic search, synonyms, price intent, filters and explainable ranking. | Production search-term aggregates were zero; ranker caller lacks some exposure/location context and ranks a page-sized candidate window. Verify telemetry, candidate retrieval, qualified impressions/position, exact-vs-alternative match and no-result recovery. Prove relevance and exposure fairness with denominators. |
| **Conversations/notifications — P1** | Shared enquiry/conversation and notification lifecycle/push retry code. Snapshot showed 2,199 unread notifications, 1,742 older than seven days. | Reconcile #469/#489 with main; resolve stale tasks; verify new-enquiry push on device; distinguish created/accepted/displayed/opened; avoid duplicate inbox/scheduler. Prove one useful alert per unresolved issue and reliable message delivery. [#469](https://github.com/isaJrKai/mudaala-cloudflare/pull/469), [#489](https://github.com/isaJrKai/mudaala-cloudflare/pull/489). |
| **Merchant operations — P0/P1** | Sales/stock, Business Insights, CSV, attribution and buyer confirmation exist. Physical-phone acceptance is open. | Complete My Business phone run; reconcile earlier reported sales with zero Sale/SaleItem/StockMovement rows in snapshot; verify stock, sales, corrections, voids, exports and navigation. Prove on-screen, database and CSV agreement. |
| **Supplier/trade — P2 after validation** | Wholesale programmes, private catalogue, applications, terms, partnerships and conversations exist in code; no production trade cycle observed. | Pilot one genuine supplier-retailer restock: price/availability freshness, MOQ/pack units, quote, accepted terms, delivery/collection, receipt, shortage and return. Prove both parties' evidence agrees. [#394](https://github.com/isaJrKai/mudaala-cloudflare/pull/394), [#382](https://github.com/isaJrKai/mudaala-cloudflare/issues/382). |
| **Services — P2 after re-audit** | Service Provider spec is documentation-only; no ServiceOffering/ServiceRequest models found. Product form has only basic quote-oriented service semantics. | Re-audit current main; validate provider demand; only then build a narrow service slice. Keep appointment confirmation, immutable quote versions, jobs and service coverage separate from product stock. Prove a service-only and mixed provider journey. [Service spec](../../SERVICE_PROVIDER_EXPERIENCE_SPEC.md). |
| **Trust/reviews/verification — design first** | Reports, moderation, appeals, policy violations and audit exist. No Review/ShopReview model; no general phone/business verification lifecycle found. | Define review eligibility, privacy, moderation, response, dispute, appeals and anti-fraud. Distinguish phone possession, business legitimacy and commercial reliability. Prove no fake badges/stars and explainable evidence. |
| **Payments/fulfilment — research first** | Seller-directed MoMo info; Mudaala does not currently hold funds. | Classify Uganda legal role and licensed-provider scope before payment initiation/custody. Map distinct collection, delivery, service-visit and B2B receipt responsibilities. Prove provider evidence and reconciliation; no wallet/escrow by assumption. [#437](https://github.com/isaJrKai/mudaala-cloudflare/issues/437). |
| **Channels/intelligence — staged** | Web, QR/NFC, Telegram; WhatsApp webhook foundation but assistant not activated. Hermes/intelligence architecture exists; broader autonomy not live. | Validate channel permission, identity linking, consent, delivery economics and shared records. Keep agents read-only/draft-first with scope, provenance, approval, idempotency, budget and kill switch. |
| **Economics/governance — ongoing** | Buyer-choice, fairness, privacy and merchant-value principles documented; willingness-to-pay/cost per useful connection unproven. | Observe repeated value before testing subscription, promotion or supplier services. Measure support/messaging/matching costs; clarify dispute ownership and data rights. Prove sustainable value without selling trust or corrupting relevance. |

## 3. Production evidence limits

The 11 December aggregate-only snapshot showed 19 active listings, five enquiries, 1,037 listing views, 2,880 shop views, five follows, four saved products, zero Sale/SaleItem/StockMovement rows, zero search-term aggregates and no wholesale programmes/partnerships.

A view is a page load, not a unique buyer or qualified impression. A contact tap is not a connected call, message or sale. Zero sales rows do not prove zero merchant sales because earlier operating reports mentioned sales; reconcile source, environment and period. Zero wholesale rows means no demonstrated trade cycle in that environment, not no demand.

## 4. Reconcile open work before acting

The 11 December GitHub review returned long-lived open PRs, some draft, stacked or non-mergeable. #504/#505 may overlap on media/audit paths; #469/#489 both touch notifications; #344/#345 are stacked intelligence work; #394/#350 are commercial expansions; #450 is a session-security proposal. Re-fetch, compare with current main, inspect changed files/tests and then refresh, split, supersede or close. An open PR is not a commitment or deployed capability.

## 5. Before choosing the next slice

1. Reconcile reported sales against production ledger evidence.
2. Observe a buyer journey from need to outcome.
3. Observe a merchant day and recurring tasks on their own device.
4. Include non-users, people who stopped using Mudaala and those who prefer WhatsApp/physical trade.
5. Record device, network, language, category, unit, location and channel.
6. Check existing records/workflows before creating new ones.
7. Define outcome, denominator, cost to serve, safety guardrail and rollback path.

**Choose by real user friction and dependency—not by the easiest PR to merge or the most impressive feature.**
