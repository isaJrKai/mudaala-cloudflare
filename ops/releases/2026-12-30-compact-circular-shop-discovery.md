# Production release: compact circular shop discovery

Date: 2026-12-30

Pull request: #615
Implementation commit: 9098e1e7fb0776855ff76d0470bac1ee025d6dc4

## Changes

- Render shops as compact circular avatars with shop name and location.
- Keep product cards and product-led discovery unchanged.
- Show the complete eligible directory in the Shops scope, grouped by category.
- Bound shop-card widths and responsive avatar sizing for narrow and tablet layouts.

## Verification

- Full PR validation: 114/114 steps passed.
- Browse horizontal-overflow regression: passed across all configured viewports.
- Shop/listing verification: passed.
- CodeQL: passed.

This release marker authorizes the guarded production deployment workflow for the merged change.
