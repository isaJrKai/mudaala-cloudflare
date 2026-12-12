# Verified authorization matrix — product enquiries

**Status:** Partial route slice verified by the pull-request CI suite.  
**Parent:** [Security P0 identity, session and tenant isolation](https://github.com/isaJrKai/mudaala-cloudflare/issues/435).  
**Evidence:** `scripts/test-telegram-commerce.ts`, run by `.github/workflows/validate-pr.yml` against the disposable CI database.

This matrix records only the product-enquiry surface inspected in this slice. It is not a complete API authorization inventory and does not close issue #435.

| Method and route | Actor and resource | Tenant / authorization rule | Protected properties and denial | Evidence |
|---|---|---|---|---|
| `GET /api/enquiries` | Authenticated user; product-enquiry inbox | Return a row only when `Enquiry.merchantId` or `Enquiry.shopperId` equals the verified session user ID. | A merchant never receives a different merchant's enquiry. Seller phone is returned only to the shopper participant; merchant inbox receives no buyer phone. Missing session is rejected by `requireUser()`. | The integration test checks the owner's inbox, the second merchant's inbox, buyer participation, and absence of a foreign merchant thread. |
| `POST /api/enquiries` | Authenticated shopper; active listing and optional same-shop basket | Resolve the merchant from the selected listing's `userId`; resolve the shopper from the verified session. Reject self-enquiry and baskets spanning sellers. | Client-provided `merchantId` and `shopperId` are not authority. The persisted row must use the listing owner and session actor, not request-body IDs. | The integration test deliberately submits conflicting participant IDs and asserts the persisted merchant, shopper and listing IDs. It also tests cross-shop basket rejection. |
| `GET /api/enquiries/[id]/messages` | Authenticated merchant or shopper who participates in the enquiry | Load the enquiry by both its ID and a participant predicate: `merchantId = session.userId OR shopperId = session.userId`. Read messages only after that check. | Non-participants receive a non-disclosing `404`. The response selects message identifiers, sender type, body, delivery status and timestamps rather than unrelated participant/account fields. | The integration test asserts that a different merchant cannot read the thread. |
| `POST /api/enquiries/[id]/messages` | Authenticated participant; open enquiry | Require the caller to be the merchant or shopper participant and require `status = OPEN`. Derive sender type and recipient from the stored participant IDs. | Non-participants receive `404`; an attempted foreign write must not create a message. A per-user message budget is applied before message creation. | The integration test asserts a different merchant receives `404` and that the message-row count is unchanged. The existing wholesale suite separately exercises participant-only wholesale message writes. |

## Boundary and evidence limits

- The API uses the verified session as the shopper identity and the listing owner as the merchant identity; request-body participant IDs are not trusted.
- The test creates disposable users, listings, profiles and enquiries in the CI database. It does not use customer records or perform production writes.
- These tests prove the product-enquiry paths described above only. They do **not** prove every route, export, analytics surface, search result, background job, account-recovery flow, session revocation path, CSRF rule, shared limiter concurrency behaviour, infrastructure MFA setting or database tenant-context design.
- The production runtime's broad application-row policy remains unchanged. No blanket RLS rewrite or production migration is part of this slice.

The next matrix slices should cover sales/stock, merchant analytics, supplier catalogue/wholesale, integrations, exports and background jobs, followed by the separate session/CSRF/recovery and operational identity evidence required by issue #435.
