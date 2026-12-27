# Walk-in Buyer Confirmation

**Status:** Review-branch implementation; not deployed.  
**Purpose:** Let a seller request buyer confirmation for in-person sales that have no Mudaala enquiry, while preserving the distinction between account-linked and anonymous responses.

## Flow

1. A merchant records the completed sale in the existing Sales & Stock workflow.
2. If the sale has no buyer enquiry/contact channel, the merchant requests confirmation and Mudaala issues a short-lived, single-use QR capability.
3. The buyer scans the QR, reviews the sale snapshot, and confirms receipt or reports a problem.
4. If the buyer is signed in, Mudaala stores a keyed identity digest. If not, the response is recorded as an unlinked buyer attestation.
5. The seller can see whether the response was identity-linked. The raw buyer ID and HMAC digest are never returned in seller APIs.

Existing enquiry-based WEB/SMS/Telegram delivery remains intact. If an enquiry has no reachable delivery channel or a provider fails, the same confirmation capability can be offered as a QR instead of losing the opportunity.

## Evidence semantics

- `CONFIRMED` means the responding buyer attested that goods were received. It does not prove payment settlement.
- `IDENTITY_LINKED` means Mudaala could attach the confirmation to an existing enquiry identity or authenticated responding account using a keyed digest.
- `UNLINKED` means a response was accepted without a reliable account identity. It must not be treated as equally strong as an identity-linked confirmation for trust scoring or learned rewards.
- QR links are single-use, hashed at rest, rate-limited and expire after seven days. The seller's authenticated session is blocked from confirming their own sale.
- The QR-ready state is stored as `READY`, not `SENT`; it means the QR capability is available for scanning, not that an SMS or Telegram message was delivered.

## What this does not do

- It does not process or verify mobile-money/bank payment.
- It does not automatically resolve disputes.
- It does not alter sale items, prices, stock movements, revenue or enquiry attribution.
- It does not upgrade an anonymous confirmation into an account-linked confirmation.

## Release checks

Run CI and tests; test unlinked in-person sale → QR issuance → anonymous response; test authenticated buyer response → identity-linked status; ensure seller self-confirmation returns 403; test existing WEB/SMS/Telegram paths and failed-provider QR fallback; verify single-use token/rate limit/expiry behavior; apply the constraint migration only to an isolated database before production release.
