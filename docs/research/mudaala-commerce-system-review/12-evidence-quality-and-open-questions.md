# Evidence Quality, Tensions and Open Questions — Research Ledger

**Research cut-off:** 11 December 2026  
**Purpose:** Preserve what evidence supports, what it cannot prove and what must be tested before strategy. No recommendation is made here.

## 1. Evidence hierarchy

| Evidence | Best use | Cannot prove |
|---|---|---|
| Government survey | Prevalence in its sampling frame | What Mudaala users will adopt |
| Randomised experiment | Causal effect of a defined intervention in its study population | Transfer to other users/categories/countries |
| Qualitative research | Routines, constraints, workarounds and mechanisms | Population prevalence |
| Observational study | Associations and possible explanations | Causality by itself |
| Audited filing | Disclosed company structure and financial information | Every strategic narrative |
| Company interview | First-hand explanation and claimed metrics | Independent causal account or audited unit economics |
| Vendor page | Public features and prices | Adoption, reliability or outcomes |
| Repository review | Apparent code paths and invariants | Workflow completion or adoption |
| Production snapshot | Records present in one environment at one time | Off-platform or historical trade |

Treat product claims as hypotheses until adoption and outcomes are observed.

## 2. Evidence tensions

### A. Phone access is not digital business readiness

MTIC's 2024 MSME survey reports 53.4% of sampled firms had access to neither smartphone nor computer and 8.3% used software in operations. UBOS's 2024/25 household survey reports 69.6% of people aged 15+ had phone access. Research ICT Africa's After Access 2022 survey reports 68% adult phone ownership but 16% smartphone ownership and 22% internet access.

These are different populations, years and measures, not a contradiction or one time series.

Sources: [MTIC MSME report](https://www.mtic.go.ug/state-of-entrepreneurship-in-uganda-report-2024/), [UBOS UHIS](https://www.ubos.org/wp-content/uploads/publications/09_2026UHIS_REPORT_2021-2026.pdf), [Research ICT Africa Uganda report](https://researchictafrica.net/research/digital-africa-post-the-pandemic-uganda-report/).

### B. Mobile-money scale is not merchant acceptance

UBOS reports mobile-money access for 47.7% of people aged 15+ in 2024/25; BoU reports large national transaction totals. SIIPS 2025 separately documents merchant barriers including hardware, fees, settlement delays, late SMS confirmation and reversals.

Account access, active use, P2P transfers, merchant acceptance, successful merchant payment and settlement are separate measures.

Sources: [UBOS](https://www.ubos.org/wp-content/uploads/publications/09_2026UHIS_REPORT_2021-2026.pdf), [BoU Statistical Abstract 2026](https://www.bou.or.ug/uploads/Bank_of_Uganda_Statistical_Abstract_2026_8e648dd8f0.pdf), [SIIPS 2025](https://www.africanenda.org/uploads/files/siips2025/siips_2025_mainreport_en.pdf).

### C. Kenya's 2026 analytics experiment has distinct comparisons

IGC's 2026 mSpark research compares a basic POS app with an enhanced version adding visual summaries/plain-language analytics. Its project report says simplified analytics improved record-keeping, but the additional record-keeping did not translate into measurable short-term performance gains.

The policy brief also compares app users with businesses receiving no app and reports better inventory knowledge, more diverse stock and higher daily sales. These are different contrasts. Do not compress the findings into either “analytics increases profit” or “digital tools do nothing”.

Sources: [IGC project report, 10 Sep 2026](https://www.theigc.org/publications/data-driven-learning-and-firm-performance-experimental-evidence-smes-kenya), [IGC policy brief, 11 Aug 2026](https://www.theigc.org/publications/data-without-insight-why-small-businesses-under-invest-record-keeping-evidence-kenya).

### D. Kampala market practice is digital and relationship-based

The 2018 market-women ethnography documents phone negotiation, MoMo and taxi-conductor delivery. A 2026 study of 40 Kampala microentrepreneurs documents trust-based customer/supplier networks, feedback and social-platform use. These do not negate low smartphone/software access in national surveys; samples and methods differ.

Sources: [Kampala market-women study](https://doi.org/10.1080/17531055.2018.1436247), [2026 Kampala microentrepreneur study](https://doi.org/10.1080/23311975.2026.2735129).

### E. African B2B outcomes are not one story

RejaReja's founder described thin margins, price wars and capital intensity behind its 2024 closure. OmniRetail has reported a more asset-light partner network and profitability. Markets, categories, partnerships, financing and logistics differ; neither settles the viability of software-led discovery.

Sources: [RejaReja closure](https://techcabal.com/2024/04/17/marketforce-shuts-down-rejareja/), [OmniRetail model](https://techcrunch.com/2024/03/14/what-african-b2b-e-commerce-startups-can-learn-from-omniretails-profitable-run/).

## 3. What Mudaala's own evidence says — and does not say

The 11 December 2026 production snapshot was aggregate-only. It showed 19 active public listings; five enquiries; 1,037 listing views and 2,880 shop views; five shop follows and four saved products; zero Sale, SaleItem and StockMovement rows; zero ShopSearchTermDaily rows; and no wholesale programmes, supplier catalogue items, retailer applications or partnerships.

Limits:
- A view is a page load, not a unique buyer or qualified impression.
- A contact tap is not a connected call, message or sale.
- Zero Sale rows do not prove zero merchant sales: prior operating reports mentioned sales. Source, environment and period need reconciliation.
- Search analytics code exists, but zero aggregate rows means no usable production demand evidence in that snapshot.
- No wholesale rows means no demonstrated trade cycle in that environment, not proof retailers do not want wholesale.
- A small catalogue cannot validate complex ranking or marketplace-wide exposure fairness.

Code review shows a transactional sale/stock core, but the real signed-in founder/physical-phone acceptance journey remains unchecked in the Master Checklist. Code existence is not adoption.

Sources: [Production depth findings](./06-production-depth-findings.md), [connected workflow depth](./07-connected-workflow-depth.md), [merchant operations audit](./09-merchant-operations-contract-audit.md), [Master Checklist](https://github.com/isaJrKai/mudaala-cloudflare/blob/main/docs/MASTER_CHECKLIST.md).

## 4. What cannot be concluded yet

External research does not establish:
- which trader segment has the strongest unsolved problem or willingness to pay;
- whether discovery is valued more than inventory/accounting tools;
- which categories create repeat discovery and sufficient local density;
- whether buyers prioritise nearby availability, price comparison, trust, delivery or something else;
- how often sellers keep offers, prices and availability current;
- Mudaala merchants' channel mix (cash, MoMo, WhatsApp, phone, walk-in, bank transfer);
- whether subscriptions, promoted visibility, referrals or supplier services are acceptable;
- whether automation reduces effort or adds another system to maintain;
- whether wholesale can work without inventory, credit or delivery risk;
- how needs differ by location, business type, literacy, shared-device access or growth ambition.

## 5. Field research required before strategy

Use observed work, not feature-preference questions alone:
1. **Merchant shadowing:** observe opening, sale, restock, supplier contact, end-of-day count and customer follow-up.
2. **Channel reconstruction:** trace a recent sale from discovery to contact, negotiation, payment, fulfilment and dispute; separate Mudaala steps from off-platform steps.
3. **Device reality:** note device type, shared/owned, data/power/connectivity, language and actual operator.
4. **Category units:** how does the merchant buy, store, sell and price each product (piece, pack, carton, kg, litre, batch)?
5. **Buyer observation:** how do buyers find shops, compare offers, assess trust, check stock, contact and collect/receive goods?
6. **Non-user research:** include people who declined, stopped using or prefer physical/WhatsApp trade.
7. **Commercial validation:** after repeated behaviour is observed, test willingness to pay and actual delivery cost.

Sample across Kampala markets, neighbourhood shops and rural traders; include food/drink, services, growing retailers, suppliers and repeat buyers. Do not infer the country from one connected Kampala cluster.

## 6. Measures that need explicit definitions

Distinguish:
- eligible vs published offer;
- seller-reported availability vs tracked stock;
- page view vs qualified impression;
- contact click vs enquiry;
- enquiry vs completed seller-recorded sale;
- seller-recorded sale vs buyer-confirmed receipt;
- buyer confirmation vs payment verification;
- revenue vs net margin after delivery, fees, returns and support;
- registered merchant vs active merchant;
- app install vs repeat use and completed task.

Ranking evaluation needs impression and position data before using clicks as relevance signals: position bias changes click probability. See [Microsoft Research — Unbiased Learning-to-Rank with Biased Feedback](https://www.microsoft.com/en-us/research/publication/unbiased-learning-rank-biased-feedback/).

## 7. Research status

This pack contains a model landscape, Uganda merchant context, production/code findings and a merchant-operations audit. It remains incomplete on direct merchant/buyer observation and willingness-to-pay validation.

**No strategic conclusion is made.** Wait until field evidence can distinguish customer pain, operating responsibility, adoption and sustainable economics.
