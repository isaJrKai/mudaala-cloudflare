# Uganda Market and Merchant Reality — Evidence Review

**Research cut-off:** 11 December 2026  
**Purpose:** Ground product and operating assumptions in Uganda-specific evidence. This is not a substitute for direct merchant research or legal advice.

## 1. The Ugandan MSME base is predominantly micro, but not homogeneous

The Ministry of Trade's *State of Entrepreneurship in Uganda 2024* is based on a nationally representative survey of 3,062 MSMEs and 300 qualitative interviews. It reports that around 90% of surveyed MSMEs are micro-enterprises, with wholesale/retail trade (including motor vehicle repair) the largest business sector at about 31.7%.

The same report says 53.4% of sampled MSMEs had access to neither a smartphone nor a computer, while only 8.3% reported using software in business operations. Cash records and handwritten ledgers remain common. These are survey-level patterns, not claims that every small retailer is offline or digitally inexperienced.

Source: [Ministry of Trade — State of Entrepreneurship in Uganda 2024](https://www.mtic.go.ug/state-of-entrepreneurship-in-uganda-report-2024/).

## 2. A second lens: women-led nano and micro enterprises

CGAP's 2025 report, *Uganda's Unseen Hands*, surveyed 500 women-owned nano and micro enterprises (378 women-led; urban/rural split approximately even). The sample is specialised: businesses had operated for more than a year, and the report focuses on women-led nano/micro firms rather than all MSMEs.

Among the surveyed women-led nano/micro enterprises:
- 78% named affordable collateral-free working capital as a top need; 22% cited access to customers.
- In the digital capability sub-sample (n=238), 25% reported using a phone app for business; 22% used social media to talk to customers or suppliers; 14% used social media for marketing; and 4% reported ordering online.
- The report describes livelihood-oriented and growth-oriented businesses with different needs, time constraints and ability to invest.

Source: [CGAP — Uganda's Unseen Hands (June 2025)](https://www.findevgateway.org/paper/2025/06/ugandas-unseen-hands-insights-and-interventions-women-led-nano-and-micro-enterprises).

**Important:** do not collapse a home-based livelihood trader, a market stall with repeat wholesale customers, a restaurant, a growing multi-staff shop and an online-first merchant into one persona. The CGAP sample itself has selection limits and excludes businesses less than one year old.

## 3. General population access is not the same as business software readiness

UBOS's 2026 Uganda Harmonised Integrated Survey reports for 2024/25 that, among people aged 15 and above:
- 69.6% had access to a mobile phone, while 62.6% personally owned one.
- Access to mobile money services was 47.7%; active use in the prior 30 days was reported by 59% under the report's separate active-account measure.
- Phone access was 79% urban versus 65% rural; mobile-money access was 58.6% urban versus 42% rural.
- Kampala recorded 88% phone access and 65% mobile-money access.

These are population measures, not business acceptance rates. Access, ownership, registration, active use, ability to accept a merchant payment, and successful settlement are different measures. Do not mix their denominators.

Source: [UBOS — Uganda Harmonised Integrated Survey 2021/22, 2023/24 and 2024/25 (May 2026)](https://www.ubos.org/wp-content/uploads/publications/09_2026UHIS_REPORT_2021-2026.pdf).

Research ICT Africa's *Digital Africa post the pandemic: Uganda report* (published 2025, based on After Access 2022 data) provides a different technology-access lens: it reports 68% adult mobile-phone ownership but 16% smartphone ownership and 22% internet access in its 2022 survey. The age, year, question and sampling definitions differ from UBOS 2024/25, so these percentages should not be compared as one time series.

Source: [Research ICT Africa — Digital Africa post the pandemic: Uganda report](https://researchictafrica.net/research/digital-africa-post-the-pandemic-uganda-report/).

## 4. The market is already hybrid, not simply “offline”

A qualitative 2018 study of market women in Kampala describes mobile phones as part of daily market operations: remote customer negotiation, mobile-money payments, repeat customer relationships, supplier coordination and sending goods to distant buyers by taxi conductor or driver. The researchers describe a hybrid of physical market selling and phone-based/mail-order relationships.

A 2026 exploratory qualitative study interviewed 40 Kampala microentrepreneurs across trade, manufacturing and services. It found trust-based customer/supplier networks, customer feedback, WhatsApp/Facebook/TikTok networking, referrals and resource sharing as recurring ways entrepreneurs adapt under constraints. It is a purposive qualitative sample, not a prevalence survey.

Sources:
- [Mobile phones in the transformation of the informal economy: stories from market women in Kampala (2018)](https://doi.org/10.1080/17531055.2018.1436247).
- [Entrepreneurial bricolage in practice: an exploratory qualitative inquiry among Ugandan microentrepreneurs (published 18 September 2026)](https://doi.org/10.1080/23311975.2026.2735129).

This evidence challenges two simplistic assumptions at once: traders are not necessarily waiting for formal digital commerce to begin trading online; and social/chat usage does not mean they want to move every relationship into a new app.

## 5. Mobile money: useful infrastructure, but adoption and trust still have friction

A field experiment involving 3,000 existing female microfinance borrowers in Kampala compared cash disbursement with direct disbursement into a business-labelled mobile-money account. After eight months, the digital-disbursement group had 11% higher business capital and 15% higher profits relative to the control; impacts were strongest among women reporting household sharing pressure. The study notes that 97% had used mobile money before. This is evidence about the form and privacy of loan disbursement for a particular population, not evidence that simply adding a mobile-money button to a marketplace causes growth.

Source: [Emma Riley, American Economic Review 114(5), 2024](https://doi.org/10.1257/aer.20220717).

The 2025 *State of Inclusive Instant Payment Systems in Africa* report says merchants' choice of payment channel is shaped by familiarity, customer demand and added services. It also documents barriers including missing POS/smartphone hardware, transaction fees, settlement delays, delayed mobile-money SMS confirmations, reversals, transaction errors and perceived unfair fees. Its merchant evidence is multi-country and should not be represented as Uganda-only.

Source: [AfricaNenda / World Bank / UNECA — SIIPS 2025](https://www.africanenda.org/uploads/files/siips2025/siips_2025_mainreport_en.pdf).

A Bank of Uganda 2025/26 statistical abstract reports mobile-money transaction volumes/value, registered and active accounts. Those totals demonstrate the importance of mobile money to the national payments system; they do **not** establish the proportion of small merchants who accept merchant payments or the share of Mudaala transactions that could be settled digitally.

Source: [Bank of Uganda — Statistical Abstract 2026, Payment Systems Statistics](https://www.bou.or.ug/uploads/Bank_of_Uganda_Statistical_Abstract_2026_8e648dd8f0.pdf).

## 6. Offline operation needs reconciliation, not optimistic sync

Maduuka's public offline design provides a useful local comparator: sales can be captured on an Android device, but official invoice numbering and inventory/ledger posting occur only after the server revalidates on reconnect. Conflicting last-unit sales are surfaced for manager review. This is a vendor's own description, not an external audit.

Source: [Maduuka offline POS app](https://maduuka.com/en/offline-pos-app/).

A weak offline implementation can create duplicate sales, negative stock or silent overwrites. Questions to test include: what data is cached; what happens when prices change while offline; how duplicate uploads are prevented; who resolves stock conflicts; and what the user sees before the server accepts the operation.

## 7. Product units are a real commerce issue, not a database detail

Ugandan trade spans goods priced by piece, bottle, cup, plate, kilogram, litre, metre, tray, sack, carton, dozen and batch. A price without a clear sale unit is ambiguous, and purchase/stock units may differ from the consumer sale unit.

GS1's global data model distinguishes packaging levels such as each/base unit, inner pack, case and pallet. Each level can represent a distinct trade item and unit relationship; the standard is a useful modelling reference, not a demand that informal traders use GTIN barcodes.

Sources: [GS1 Global Data Model Implementation Guideline 1.16](https://ref.gs1.org/guidelines/gdm-implementation/1.16.0/), [GS1 trade-item unit descriptors](https://ref.gs1.org/guidelines/tiig/).

Uganda's Weights and Measures framework and UNBS Legal Metrology functions are relevant where goods are sold by weight, length, volume or measured quantity. Any future unit conversion or quantity feature should be reviewed against applicable local rules; this note does not assert legal compliance.

Sources: [Weights and Measures Act, Cap. 84](https://ulii.org/akn/ug/act/1992/11/eng@2023-12-31), [UNBS Legal Metrology](https://www.unbs.go.ug/).

## 8. Regulatory boundaries to keep visible

This is issue-spotting only; have Ugandan counsel confirm applicability to Mudaala's actual role and contracts.

- **Electronic Transactions Act, 2011, section 23:** suppliers/sellers offering goods or services through an electronic transaction must provide specified identity, contact, product, total-price, payment, terms, delivery, records, returns/refunds, dispute and privacy information. Whether particular platform activities make Mudaala a supplier/seller or an intermediary requires legal interpretation; do not assume the seller's duty automatically becomes the platform's duty, or vice versa.  
  Source: [ULII — Electronic Transactions Act (Cap. 99 consolidation)](https://ulii.org/en/akn/ug/act/2011/8/eng%402023-12-31).
- **National Payment Systems Act, 2020:** offering a payment service, operating a payment system or issuing a payment instrument generally requires Bank of Uganda licensing unless an exception applies. Do not add custody, pooled funds, escrow, settlement or payment routing without a separate legal and licensed-partner analysis.  
  Source: [ULII — National Payment Systems Act](https://ulii.org/akn/ug/act/2020/15/eng@2023-12-31).
- **Data Protection and Privacy Act, 2019:** purpose, lawful basis, notice, security, minimisation, data quality and data-subject rights apply to personal data processing. Behavioural search/follow/location signals should have an explicit purpose, access boundary and retention rule.  
  Source: [ULII — Data Protection and Privacy Act](https://ulii.org/akn/ug/act/2019/9/eng@2023-12-31).
- **PDPO registration:** the Government business licensing portal states that data collectors, controllers and processors must register and renew annually. Verify Mudaala's own registration and roles rather than assuming this is complete.  
  Source: [Government of Uganda — PDPO registration](https://doingbusiness.finance.go.ug/licensing/pdpo-data-protection-registration).

## 9. What still needs field validation

The evidence above does not tell us what Mudaala's actual merchants will use. Validate with distinct groups: urban market traders, rural shop owners, food/drink sellers, service businesses, growing multi-staff retailers, home-based businesses, wholesale suppliers and repeat buyers. Observe real workflows on the devices they actually use, including shared phones and low-data conditions.

Do not equate “has a phone,” “uses WhatsApp,” “uses mobile money,” “has an active merchant account,” “keeps a digital ledger,” and “wants a marketplace app.” They are separate states.

**No strategic direction is selected in this document.**
