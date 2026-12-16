# Mudaala Pulse P1 — discovery baseline release

Date: 2026-12-16 (Africa/Kampala)

## Merged implementation

- PR #567: https://github.com/isaJrKai/mudaala-cloudflare/pull/567
- Merge commit: e1ca14e0fd7d9e7487ed837c51efb41e5f052386
- P1 gate: issue #565
- Master roadmap: issue #163

## What is now in main

- The PULSE_RANKING_ENABLED check is centralised in isPulseRankingEnabled().
- The flag remains fail-closed: only the exact value "true" opts in; unset, false, uppercase and whitespace-padded values remain off.
- The normal Browse behavior and ranking weights are unchanged.
- A versioned synthetic Uganda-style search benchmark covers essimu, amatooke, engatto, dodo, sukuma wiki and a Samsung Galaxy query.
- A synthetic discovery benchmark checks category/locality relevance, precision@5, NDCG@5, seller diversity, bounded exposure balance and deterministic rotation.
- No buyer, seller or live listing data was copied into fixtures.

## Verification

- Validate Mudaala PRs: 104/104 steps passed.
- CodeQL Security Analysis: passed.
- Verify shop, listing and public responses: 11/11 steps passed.
- The full validation included Prisma/schema and migration/RLS checks, restricted-role API/account-isolation tests, browser journeys, mobile viewport overflow checks, and the blocking dependency audit.

## Deliberate release limitation

This release does not turn on experimental ranking and does not start a live A/B experiment. The P0 exposure aggregate has no experiment-arm dimension. A live comparison must have a separately reviewed privacy-safe design, adequate aggregate sample thresholds, a kill switch and rollback criteria. Synthetic fixtures are an offline regression baseline, not evidence of live ranking quality.
