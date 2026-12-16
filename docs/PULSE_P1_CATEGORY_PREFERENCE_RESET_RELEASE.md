# P1 buyer category preference reset release

Date: 2026-12-16 (Africa/Kampala)

## Delivered

PR #569 — https://github.com/isaJrKai/mudaala-cloudflare/pull/569  
Merge commit: da409abd45cef20c04301ec492a047c81d562530

Browse now exposes a quiet **Reset suggestions** action when a buyer has stored category interests. The action reuses the existing preference ownership model:
- Signed-in buyers delete only their own CategoryInterest records through the existing authenticated API.
- Guests clear only the guest-local category-interest key.
- The reset returns Browse category ordering to its canonical default.
- Buyers with no saved preference see no extra control.

No schema migration, new preference store, URL profile, shared-cache personalization, or change to ranking was introduced.

## Verification

- Full exact-head validation: 104/104 steps passed.
- Dedicated Cloudflare Worker build/type-check/public-response verification: passed 11/11.
- CodeQL: passed.
- Real-browser checks include the synthetic guest preference reset, saved-search persistence, mobile cart, notification actions, 2/3/4-column Browse grid and horizontal overflow across the configured app routes/viewports.
- The merge itself does not prove production deployment. Follow the guarded Cloudflare deployment and live verification workflow below.

## Guardrails

- PULSE_RANKING_ENABLED remains OFF.
- The reset action does not activate per-product ranking or change product ordering by engagement.
- Production preference records were not modified during CI; tests use isolated synthetic guest and account fixtures.
