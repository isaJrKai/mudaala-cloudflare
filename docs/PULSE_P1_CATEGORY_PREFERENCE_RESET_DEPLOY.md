# Guarded production release trigger — P1 category preference reset

This main-branch commit is intentionally marked for the repository's protected Cloudflare production workflow.

Source implementation:
- PR #569 merged as `da409abd45cef20c04301ec492a047c81d562530`.
- Full exact-head validation passed 104/104.
- Dedicated Worker verification passed 11/11.
- CodeQL passed on the exact PR head.
- Release notes: `docs/PULSE_P1_CATEGORY_PREFERENCE_RESET_RELEASE.md`.

The release changes only the Browse UI to expose the existing account/guest preference reset path. No database migration is required. Experimental ranking remains disabled.
