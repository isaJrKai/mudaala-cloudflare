# Mudaala Pulse — P1 compact discovery release

Date: 2026-12-16 (Africa/Kampala)

## Release scope

This release contains the first P1 presentation slice from the founder-supplied Gumtree reference. It changes the product-discovery presentation only; it does not activate experimental ranking, personalisation or any new price-event behavior.

Merged implementation:
- PR #566 — https://github.com/isaJrKai/mudaala-cloudflare/pull/566
- Merge commit: 3cc24ad0bf8bfd76e85b09da748599aa64fa3955
- Design brief: issue #564 — https://github.com/isaJrKai/mudaala-cloudflare/issues/564

## Delivered in code

- Shared listing cards use compact 4:3 landscape imagery instead of the previous 4:5 portrait treatment.
- Decorative outer card framing, shadows and photo/seller-row separators are removed where they did not communicate an actual interaction.
- Titles, prices and seller metadata use a consistent left edge and a fixed two-line title rhythm.
- Browse, shop catalogue and Recently Added grids use two columns on phones, three on tablet and four on desktop.
- Home Best Offers and Related Listings follow the same whitespace-led, border-light treatment.
- Loading skeletons match the final card dimensions and responsive grid.
- Existing product open/save/add behavior, keyboard focus, touch targets and P0 exposure/open tracking are preserved.

## Verification on the merged PR head

- Full repository validation: 104/104 steps passed.
- Dedicated Cloudflare Worker build/type-check and public listing verification: passed.
- CodeQL: passed.
- Real-browser saved-search, mobile cart and notification journeys: passed.
- Browse overflow/layout check: passed across the repository's 11 viewport widths and 11 routes, including the 2/3/4-column breakpoint assertions.
- Blocking dependency vulnerability audit: passed.

## Remaining release and product gates

- This merge is not itself evidence of production deployment. The repository's `deploy-cloudflare.yml` intentionally deploys only after a main-branch commit carries the `[deploy-production]` marker or a manual workflow dispatch.
- After this release commit, wait for the guarded Cloudflare workflow to complete its build, moderation-secret check, version capture, deployment, live health/database, asset, cookie and legacy-domain smoke checks. The workflow includes automatic rollback on deployment/health failure.
- After deployment, verify the live visual result on `https://mudaala.store` on desktop and mobile. This document does not mark the live product verification complete.
- P1 ranking, search-quality benchmark, fairness, buyer-controlled personalisation, price events and Daily Drop remain in progress/backlog under issues #163 and #565.
- P2 Boards, Price Pulse, Wrapped and deeper discovery remain queued in the P1→P2 sequence on issue #163.

No experimental ranking flag is enabled by this release.
