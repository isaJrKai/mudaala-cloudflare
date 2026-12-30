# Category-led shop discovery release

- Pull request: #614
- Source implementation commit: `8d106286eacd8516da63a80076023cb3f7a9ad7c`
- Replaced discovery scope pills with minimal text tabs.
- Grouped shops into category blocks with rotating four-shop samples and daily bounded directory windows.
- Applied seller mixing before listing pagination.
- Full PR validation passed, including browser journeys, mobile viewport checks, CodeQL, and shop/listing checks.

This commit triggers the guarded production deployment workflow. Production is not considered released until the workflow's live health, asset, authentication-boundary, legacy-host, and source-pointer checks pass.
