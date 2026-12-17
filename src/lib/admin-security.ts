/**
 * Admin console access requires recent password authentication and a recent
 * authenticator proof. Both pieces of evidence are checked on every privileged
 * API request and by the server-rendered admin dashboard.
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
