# Production verification safety

**Status:** Active engineering rule for production smoke tests.

## Purpose

Production verification should establish that the deployed application works without manufacturing business history that the production retention controls are designed to preserve.

## Production smoke-test boundary

Production smoke tests may perform narrowly scoped, temporary account lifecycle checks when necessary:

- Register one freshly generated test identity with non-reusable credentials.
- Exercise authentication and read-only user/business views.
- Exercise GET/HEAD/OPTIONS endpoints and verify response shape, access control and rendering.
- On the business dashboard, intercept and abort the automatic `POST /api/growth/events` event with type `SHOP_OPENED`. It is persisted merchant-growth history, not disposable test telemetry; never send it for a synthetic test account.
- Initiate an external identity-link flow only when the test can stop before leaving Mudaala; do not complete OAuth with a real third-party account.
- Delete the temporary account only while it remains eligible for ordinary self-service deletion. Verify the response and confirm the session is no longer authenticated.
- Do not log the generated phone, password, session cookie, OAuth state, tokens or other credentials.

A live test that needs to create a business record must use a separately approved, explicitly reversible path. Do not treat a temporary account as disposable after it has created retained commercial or trust records.

For browser-based production checks, intercept API traffic and fail closed on any unexpected mutating request. Allow only exact, documented paths and methods required by the test. Do not allow generic POST/PATCH/PUT/DELETE access.

## Isolated test boundary

The following behaviours belong in CI against a disposable PostgreSQL database and local test application:

- Business-product creation and edits.
- Sale creation, multi-item sales and buyer-confirmation lifecycle.
- Returns, sale voids, stock adjustments, restocks, damage and stock-history transitions.
- Any test that needs to assert account-deletion behaviour when protected sales, stock, affiliate, wholesale, dispute, trust or provider-backed media records exist.
- Direct database setup/cleanup of test fixtures.

CI must not point these test jobs at production Supabase. The validated PR workflow currently provisions a disposable PostgreSQL database and runs the API and Playwright business journeys against the local application.

## Account deletion is not a test-data cleanup bypass

`DELETE /api/account` requires the account password and locks the user row while it checks for protected descendants. Where recorded commercial or trust history exists, it returns HTTP 409 and leaves the account and records intact.

That response is an intentional preservation control. Do not:
- Weaken the guard to make a smoke test pass.
- Cascade-delete sales, sale items or stock movements to remove a test account.
- Delete rows directly in production to work around a 409.
- Add a hidden production cleanup endpoint or service-role deletion shortcut.
- Claim cleanup succeeded without checking the response and confirming the session is invalidated.

An account with protected history requires a separately reviewed retention/anonymization decision. The policy in `docs/ACCOUNT_DELETION_AND_RETENTION_POLICY.md` remains the governing engineering reference; it is proposed engineering policy, not a claim of published legal compliance.

## Incident record — 12 December 2026

The live My Business verifier exercised product, sales and stock operations using a newly registered production test account, then attempted to delete that account. The account-deletion route correctly refused because business history had been recorded. The verifier therefore failed during its `finally` cleanup step.

A read-only count of records created in the same time window found one new user, two business products, two sales, three sale items and nine stock movements, with no business profile. Those records were consistent with the verifier run, but no identity values are included here.

No manual production deletion was performed. The prior account and associated business history were left intact for a separate retention review.

The live verifier has since been changed to read-only business verification after authentication, with a narrow mutation guard. A first run of that verifier also confirmed that mounting the dashboard automatically attempts to persist a `SHOP_OPENED` merchant-growth event. The browser guard aborted that request before it reached the server; the verifier initially failed because it classified the expected blocked event as an unexpected mutation. The guard now verifies that this exact event is intercepted and continues to reject every other unapproved write. Detailed sales/stock workflows remain covered by the disposable-database CI browser and API tests.

## Completion evidence

A successful live verification must show:

- Temporary account registration succeeded.
- Authenticated dashboard and analytics reads succeeded for 30-day and 7-day periods.
- Business products and sales were read successfully without creating records.
- The expected `SHOP_OPENED` Growth Coach event was intercepted and aborted before transmission; no synthetic growth event was written.
- The browser mutation guard did not block any other unapproved write.
- The mobile viewport check passed.
- Account deletion returned success for the still-empty test account.
- A follow-up authenticated-session check returned `{ "user": null }`.

A successful live smoke test does not replace the isolated CI business lifecycle tests, a backup, a restore drill, or a retention-policy review.
