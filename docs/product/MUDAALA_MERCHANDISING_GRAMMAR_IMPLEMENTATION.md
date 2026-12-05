# Mudaala merchandising grammar implementation

**Reference:** Mudaala Showroom Design Standard and Merchandising Grammar Specification, 5 December 2026  
**Branch:** `feature/showroom-merchandising-grammars`  
**Release status:** Implementation candidate; production deployment is gated on CI, migration review and live verification.

## Implemented

### Shared grammar engine
- Versioned declarative Editorial, Aisle, Specification and Room grammars.
- Category-level resolution with merchant-confirmed bindings taking precedence.
- Advisory catalogue-signal proposals, explicit no-evidence/no-guess behaviour and a large technical-catalogue Editorial guard.
- Identity tokens are kept separate from grammar composition tokens.
- Existing 20 showroom template identities are retained.

### Typed catalogue data
- Additive Prisma models and PostgreSQL migrations for typed listing attributes, category grammar bindings, append-only grammar audit history and quantity price tiers.
- Owner-scoped GET/PUT API for typed listing attributes and wholesale price tiers.
- Validation for attribute value types, numeric precision, unique keys/order, UGX integer prices and non-overlapping quantity bands.
- Seller listing editor now exposes structured attribute and quantity-tier controls.
- Conservative legacy JSON backfill script: dry-run by default, explicit environment guard for writes, no unit inference, no overwriting existing typed values, no nested-object guessing and no deletion of legacy JSON.

### Showroom composition and merchant controls
- Public showroom payload exposes typed attributes, quantity tiers and category bindings.
- Category-level compositions render portrait Editorial cards with variant size availability, compact Aisle cards with per-shop basket controls, Specification data rows with tier prices, and Room landscape scenes with dimensions and delivery/instalment facts when merchants supply them.
- Seller showroom editor supports category grammar confirmation and compact side-by-side previews using the merchant's actual products.
- Existing private full-size showroom preview route remains the publication checkpoint; saving a draft opens that preview.

### Buyer workflows
- Specification product rows expose quantity selection, tier-aware estimated totals and structured WhatsApp bulk quote messages with product reference, quantity, price and showroom link.
- Room product cards expose a width-fit helper when a typed width is available, plus preferred viewing date/time and a prefilled WhatsApp enquiry.
- Aisle quick-add basket controls remain available in the listing grid.

### Validation
- Unit tests cover grammar distinctions, category resolution, confirmation precedence, inference blocking, typed values, UGX unit price and identity-token isolation.
- API integration tests cover seller grammar confirmation, audit events, typed attribute and tier writes, owner-scoped read/write access, invalid units and overlapping tiers.
- CI runs isolated PostgreSQL migration/RLS checks, restricted-role API tests, Prisma validation, TypeScript, lint and Worker build.

## Remaining acceptance evidence

The following cannot be claimed from code or CI alone and must be executed against real merchant catalogues and devices:

1. Import four real Kampala catalogues (at least 40 products each) and record missing typed fields and image roles.
2. Verify the conservative backfill in dry-run against production-shaped data; approve and run it only after reviewing the report and backup/restore readiness.
3. Execute the 10-participant blind greyscale study at 360px and 1280px; retain raw responses and meet the 90% overall / 80% per-showroom gates.
4. Execute swap tests with three reviewers and task-completion tests against the generic control layout.
5. Run throttled 3G performance and accessibility audits on all four live catalogues.
6. Complete real end-to-end payment, delivery, WhatsApp enquiry-to-order, stock accuracy and merchant-recognition checks.
7. Confirm actual merchant-owned products, photos, units, delivery data and showroom assignments before broad self-onboarding.

These are empirical release gates. They must be reported as executed or not executed, never inferred from implementation.

## Deployment safety

- Migrations are additive and preserve existing listing JSON.
- Do not auto-change a merchant-confirmed grammar on a live showroom.
- Do not execute the legacy backfill without an approved dry-run report and a verified database backup.
- Do not claim the blind study, merchant task tests, payment completion or 3G budgets have passed until evidence is attached.
- Production release must use the repository's normal deployment pipeline and verify the live `mudaala.store` showroom routes after deployment.
