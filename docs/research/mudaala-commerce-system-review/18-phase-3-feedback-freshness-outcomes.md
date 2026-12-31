# Phase 3 — feedback, freshness confirmation and trade outcomes

**Date:** 31 December 2026  
**Scope:** close the evidence loop without introducing checkout, payment custody, delivery dispatch or a new order model.  
**Status:** candidate implementation on `main`; release is held by the current production recovery/security freeze.

## What Phase 3 adds

- A seller can explicitly reconfirm the current availability value from the listing's seller controls. The control calls the existing owner-only `PATCH /api/listings/:id` availability path, including when the selected value has not changed. That existing path refreshes `availabilityUpdatedAt`, applies the existing rate limit and rejects manual overrides when tracked inventory is authoritative.
- The seller sees the date of the last availability confirmation. Tracked inventory listings continue to take their availability from the stock ledger and do not show a manual reconfirmation control.
- API integration coverage checks that reconfirming the same state refreshes its evidence timestamp without changing public listing quantity, and that another seller cannot perform the action.

## Evidence loops already present and retained

- Buyers can report incorrect listing information using the existing report path and the `WRONG_INFO` reason. Reports enter the moderation queue; they do not directly rewrite seller data.
- General feedback is accepted through the existing feedback endpoint and notifies configured admins. Reports and feedback have independent rate limits.
- A seller can request one-time buyer receipt confirmation for a completed sale linked to an enquiry. The raw token is sent over an available opted-in channel; only its hash is stored. The buyer can confirm receipt or report a problem. The token is single-use and expires.
- Seller sales records expose buyer-confirmation state, including awaiting, confirmed, disputed, failed delivery and expired. Business insights separate recorded revenue from buyer-confirmed revenue and explicitly label the latter as buyer-reported receipt, not payment verification.
- Merchant analytics already distinguish listing views and contact-button taps from enquiries and confirmed sales. Enquiry conversion and repeat-buyer aggregates use their defined evidence boundaries and privacy-preserving buyer keys.

## What this phase does not claim

- The freshness windows in `catalogue-truth.ts` (12 hours for perishable food/produce, 72 hours general, 7 days electronics) remain initial operational hypotheses. They have not been statistically calibrated against a sufficiently large, representative set of merchant reconfirmations and buyer outcomes. Phase 3 adds a way to gather better timestamp evidence; it does not silently change the windows or train a ranking model.
- A seller's delivery toggle and notes are a self-described service offer, not verified area coverage, dispatch acceptance, proof of delivery or courier quality.
- Buyer receipt confirmation does not prove that cash, bank or mobile-money funds cleared.
- The current product remains discovery, enquiry, seller-recorded trade and evidence capture. This phase does not introduce checkout, platform payment collection, escrow, delivery dispatch, settlement, automated returns or a claims adjudication service.

## Verification and release gates

1. Run the full disposable-PostgreSQL API, UI/type, lint, migration-history and Worker build validations against the exact candidate commit.
2. Keep the production smoke read-only. It must check the current public recommendation response contract as well as app/database health, anonymous session isolation, canonical documents and static assets.
3. Do not deploy while the master checklist's production freeze remains active. The required fresh encrypted database + Storage backup and isolated restore proof, Cloudflare account MFA enforcement, and real-phone QR/contact/feedback acceptance are owner-level gates. No credentials, customer fixtures or production records are to be used to simulate these actions.
4. After those owner gates are evidenced and the freeze is formally cleared, release the exact validated commit and run the normal production deployment plus live health, static asset, authentication and buyer/seller journey checks.

## Calibration work after reliable evidence accumulates

Collect only operationally necessary, aggregate evidence: reconfirmation intervals by broad category, the share of offers whose status changes after reconfirmation, buyer reports of wrong availability, enquiry conversion and buyer-reported receipt outcomes. Review category differences with merchants beyond Kampala before changing freshness windows. Do not store raw buyer identities or coordinates for ranking, and do not treat reports, clicks or seller-entered sales as verified outcomes.
