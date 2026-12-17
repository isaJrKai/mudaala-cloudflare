// Mudaala - administrator identity gate for deployment-level settings.
// Production privileges are bound to stable database user IDs, never to
// an unverified phone string. ADMIN_PHONES remains a development/test fixture
// fallback only when no ID allowlist is configured and NODE_ENV is not production.

import { ApiError, requireUser } from './api'
import { db } from './db'
import { getCurrentSessionRecord } from './auth'
import { hasFreshAdminPasswordAndMfaSession, hasFreshAdminPasswordSession } from './admin-security'
import { phoneCandidates } from './validation'
import type { User } from '@prisma/client'
import { isMediaTestAdmin, mediaTestingModeEnabled } from './merchant-media'

function configuredAdminIds(env: Record<string, string | undefined>): string[] {
  return (env.ADMIN_USER_IDS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function adminPhoneSets(env: Record<string, string | undefined>): string[][] {
  return (env.ADMIN_PHONES ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => phoneCandidates(entry))
}

/**
 * Pure authorization decision, exported so production/development behavior
 * can be tested without changing process-global environment variables.
 * A configured ID list always takes precedence. Production fails closed when
 * it is missing/empty, even if a legacy phone allowlist is still present.
 */
export function isAdminIdentity(
  user: Pick<User, 'id' | 'phone'>,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const ids = configuredAdminIds(env)
  if (ids.length > 0) return ids.includes(user.id)
  if (env.NODE_ENV === 'production') return false
  const phone = user.phone
  return adminPhoneSets(env).some((candidates) => candidates.includes(phone))
}

export async function requireAdmin(message = 'Only the shop admin can change deployment settings'): Promise<User> {
  const session = await getCurrentSessionRecord()
  if (!session) throw new ApiError(401, 'Sign in to access administrator controls')
  const user = session.user
  if (!isAdminIdentity(user)) throw new ApiError(403, message)
  if (!hasFreshAdminPasswordSession(session)) {
    throw new ApiError(403, 'Administrator access requires a password sign-in within the last hour. Sign out and sign in again with your password.')
  }
  const mfa = await db.adminMfa.findUnique({
    where: { userId: user.id },
    select: { enabledAt: true },
  })
  if (!mfa?.enabledAt || !hasFreshAdminPasswordAndMfaSession(session)) {
    throw new ApiError(403, 'Administrator access requires authenticator verification. Sign out and sign in again.')
  }
  return user
}

/** A fresh password-only administrator session may enroll MFA, but cannot use privileged admin APIs. */
export async function requireAdminMfaSetupSession() {
  const session = await getCurrentSessionRecord()
  if (!session) throw new ApiError(401, 'Sign in to secure administrator access')
  if (!isAdminIdentity(session.user)) throw new ApiError(403, 'This account cannot enroll administrator MFA')
  if (!hasFreshAdminPasswordSession(session)) {
    throw new ApiError(403, 'Sign in again with your Mudaala password before setting up administrator MFA')
  }
  if (session.mfaVerifiedAt) {
    throw new ApiError(409, 'Authenticator verification has already been completed for this session')
  }
  return session
}

/** Boolean form for surfaces that branch instead of throwing - e.g. the
 * public listing API lets admins see their own hidden listings back. */
export function isAdminUser(user: Pick<User, 'id' | 'phone'>): boolean {
  return isAdminIdentity(user)
}

/** Feature-specific admin gate. During private testing, only the explicitly
 * allowlisted administrator may use media or advertising administration.
 * Outside test mode this preserves the existing administrator policy.
 */
export async function requireMediaTestAdmin(message = 'This feature is restricted to the designated test administrator'): Promise<User> {
  if (!mediaTestingModeEnabled()) throw new ApiError(404, 'Private media testing is not enabled')
  const user = await requireUser('Sign in to access private media testing')
  if (!isMediaTestAdmin(user.id, false)) throw new ApiError(404, 'This feature is not available')
  return user
}
