/**
 * Admin console access requires a recent password-authenticated session.
 *
 * This is a short-lived reauthentication gate, not a substitute for MFA. A
 * separate MFA enrollment and recovery flow remains a security requirement.
 */
export const ADMIN_PASSWORD_SESSION_MAX_AGE_MS = 60 * 60 * 1000

export interface AdminSessionAuthEvidence {
  authMethod: string
  createdAt: Date
}

export function hasFreshAdminPasswordSession(
  session: AdminSessionAuthEvidence,
  now = Date.now(),
): boolean {
  const createdAt = session.createdAt.getTime()
  const age = now - createdAt
  return session.authMethod === 'PASSWORD' &&
    Number.isFinite(createdAt) &&
    age >= 0 &&
    age <= ADMIN_PASSWORD_SESSION_MAX_AGE_MS
}


export interface AdminMfaSessionEvidence extends AdminSessionAuthEvidence {
  mfaVerifiedAt: Date | null
}

export function hasFreshAdminPasswordAndMfaSession(
  session: AdminMfaSessionEvidence,
  now = Date.now(),
): boolean {
  if (!hasFreshAdminPasswordSession(session, now) || !session.mfaVerifiedAt) return false
  const verifiedAt = session.mfaVerifiedAt.getTime()
  const createdAt = session.createdAt.getTime()
  return Number.isFinite(verifiedAt) &&
    verifiedAt >= createdAt &&
    verifiedAt <= now &&
    now - verifiedAt <= ADMIN_PASSWORD_SESSION_MAX_AGE_MS
}
