# Administrator authenticator MFA

Mudaala platform administrator access requires a password-authenticated session and a recently verified authenticator factor. This control applies to the designated platform administrator, not ordinary shoppers or sellers.

## Sign-in

1. The administrator signs in with the existing Mudaala password.
2. When MFA is already enabled, the login endpoint creates a five-minute, one-use challenge and does not create a normal session yet.
3. The administrator submits a six-digit TOTP code or an unused recovery code.
4. The verifier creates a one-hour session marked with `mfaVerifiedAt`. Both the password-session age and MFA-verification age are checked by `requireAdmin()`.
5. A TOTP time counter can be consumed only once. A recovery code can be consumed only once.

Google and Telegram Mini App sessions cannot authorize administrator actions or first-time MFA enrollment; an administrator must use the account password and authenticator.

## Initial enrollment

A designated admin without an enabled MFA credential is allowed into the MFA setup page after a fresh password sign-in. The admin scans the displayed QR code or enters its key manually, then proves possession by entering a current code. MFA is not enabled until that proof succeeds.

Ten 128-bit one-use recovery codes are generated after enrollment. They are shown once. Store them offline or in a secure password manager, separate from the authenticator device. Anyone with one unused recovery code can complete one administrator sign-in.

## Storage and abuse controls

- The TOTP secret is encrypted with AES-256-GCM using a key derived from the production `SETTINGS_ENCRYPTION_KEY` (domain-separated from other settings encryption uses). It is never stored in plaintext.
- Recovery codes are stored as user-bound SHA-256 digests. They contain 128 bits of random entropy, so a database-only attacker cannot practically guess them.
- Challenge cookies are HttpOnly, SameSite=Lax, path-scoped, random 256-bit values; only their SHA-256 digests are stored.
- Each administrator has at most one active password challenge, enforced by a database uniqueness constraint and upsert. Challenges expire after five minutes, admin sessions after one hour, and both enrollment confirmation and sign-in verification attempts are limited by the shared Durable Object rate limiter.
- Enrollment, successful MFA verification and recovery-code use are written to the append-only administrative audit log.
- MFA records are protected by RLS, with direct Supabase Data API access denied and runtime-only table grants.

## Recovery and key handling

Mudaala does not provide a password-only MFA reset endpoint. If the authenticator and all recovery codes are lost, the platform owner must complete a separately verified manual recovery procedure, revoke existing sessions, and re-enroll the designated administrator. Do not bypass MFA by editing the admin allowlist or weakening `requireAdmin()`.

Do not rotate or replace `SETTINGS_ENCRYPTION_KEY` without a reviewed secret-migration plan. Existing encrypted TOTP credentials depend on that key; losing it requires a controlled re-enrollment.

## Deployment checklist

1. Merge the reviewed change through the normal protected PR process.
2. Apply the additive Prisma migration before serving code that reads the new tables/column.
3. Confirm the Worker has its existing production `SETTINGS_ENCRYPTION_KEY` secret configured; never copy the value into source or logs.
4. Deploy the application and sign in to `/admin/security` with the designated account's password.
5. Enroll an authenticator, verify it, and save the recovery codes before closing the page.
6. Sign out and test a new password + TOTP login, then verify that password-only sessions and unverified API requests are denied.
7. Keep an offline recovery record and confirm the owner knows the manual recovery procedure.

This change does not itself enable MFA on the Cloudflare account or the GitHub organization. Those infrastructure identities must be protected separately.
