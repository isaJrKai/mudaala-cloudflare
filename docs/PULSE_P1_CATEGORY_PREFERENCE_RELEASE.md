# Pulse P1 — buyer-controlled category suggestions

Release date: 2026-12-16 (Africa/Kampala)

## Change
- PR #569 merged as `da409abd45cef20c04301ec492a047c81d562530`.
- Browse now exposes `Reset suggestions` beside the discovery controls only when the buyer has recorded category preferences.
- Signed-in reset calls the existing account-scoped DELETE endpoint; guest reset clears only the Mudaala guest category-interest key.
- Resetting immediately returns category ordering to the canonical default.
- No schema/migration, new tracking identifiers, ranking weight changes, or feature-flag changes.

## Verification
- Full repository validation: 104/104 passed.
- Cloudflare Worker verification: 11/11 passed.
- CodeQL: 10/10 passed.
- Existing API integration tests verify category preference account isolation and server-side reset.
- Browser regression seeds a synthetic guest preference in an isolated browser context, clicks Reset suggestions and verifies both localStorage and UI state clear.

## Guardrails
- Experimental Pulse ranking remains disabled.
- No buyer preference data is added to URL parameters or shared cache keys.
- This is a preference-control improvement, not evidence of improved recommendation quality.
- Remaining live verification: production deployment workflow and post-deploy public Browse/mobile checks.
