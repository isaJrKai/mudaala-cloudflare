# Buyer-aware recommendations release

- Pull request: #616 — https://github.com/isaJrKai/mudaala-cloudflare/pull/616
- Merged implementation source: `e9000c823ae9b399a5ac2e695c44ff220d322d8e`
- Adds a private, explainable buyer recommendation feed using explicit account-owned category interests, saved products/searches, followed shops, buyer enquiries and buyer-confirmed purchases.
- Uses optional, request-only buyer location and the existing seller coordinates rounded to approximately 100 metres. The engine reports coarse proximity, not route distance or delivery serviceability.
- Adds bounded seller exposure fairness and a small buyer-confirmed-outcome contribution, without treating views, enquiries or contact clicks as completed sales.
- Adds the Browse recommendation shelf, a general-picks control, truthful recommendation reasons, and aggregate-only impression/open measurement on a distinct recommendation surface.
- Leaves anonymous discovery available and does not collect contacts, raw search histories, private device identifiers or buyer location for storage.
- Quality baseline includes Uganda-oriented synthetic Precision@5 / NDCG@5 and merchant-diversity tests, plus API account-isolation and response privacy integration tests.

## Release evidence

- Exact-head PR validation: 114/114 steps passed.
- CodeQL Security Analysis: passed.
- Shop/listing/public-response verification: passed.
- workers.dev migration validation: passed.
- The guarded production workflow performs the compatibility bridge rollout, static asset verification, read-only health/auth checks, and automatic rollback if deployment verification fails.

This marker explicitly authorises the guarded production deployment.