import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { route, jsonError, jsonOk, parseBody } from '@/lib/api'
import { db } from '@/lib/db'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { hashSessionToken } from '@/lib/session-token'
import { isAdminIdentity } from '@/lib/admin'
import { auditActorRef } from '@/lib/audit'
import { setSessionCookie } from '@/lib/auth'
import { bearerAuthEnabled } from '@/lib/env-flags'
import {
  ADMIN_MFA_SESSION_TTL_MS,
  clearAdminMfaChallengeCookie,
  decryptTotpSecret,
  getAdminMfaChallengeToken,
  hashAdminMfaChallenge,
  hashRecoveryCode,
  matchingTotpCounter,
  normalizeRecoveryCode,
} from '@/lib/admin-mfa'

const schema = z.object({ code: z.string().trim().min(6).max(64) })
const VERIFY_WINDOW_MS = 10 * 60 * 1000

export async function POST(request: Request) {
  return route(async () => {
    const { code } = await parseBody(request, schema)
    const challengeToken = await getAdminMfaChallengeToken()
    if (!challengeToken || challengeToken.length !== 64) {
      await clearAdminMfaChallengeCookie()
      return jsonError(401, 'Your administrator sign-in challenge has expired. Sign in again.')
    }

    const challengeHash = hashAdminMfaChallenge(challengeToken)
    const ip = getClientIp(request)
    const [ipVerdict, challengeVerdict] = await Promise.all([
      hit(`admin-mfa:verify:ip:${ip}`, 10, VERIFY_WINDOW_MS),
      hit(`admin-mfa:verify:challenge:${challengeHash}`, 5, VERIFY_WINDOW_MS),
    ])
    const blocked = !ipVerdict.ok ? ipVerdict : !challengeVerdict.ok ? challengeVerdict : null
    if (blocked) {
      return jsonError(429, 'Too many verification attempts. Sign in again after the waiting period.', undefined, {
        'retry-after': String(blocked.retryAfterSeconds),
      })
    }

    const challenge = await db.adminMfaChallenge.findUnique({
      where: { tokenHash: challengeHash },
      include: {
        user: { select: { id: true, phone: true, name: true, country: true, createdAt: true, suspendedAt: true } },
      },
    })
    const now = new Date()
    if (!challenge || challenge.expiresAt <= now || challenge.user.suspendedAt || !isAdminIdentity(challenge.user)) {
      await clearAdminMfaChallengeCookie()
      return jsonError(401, 'Your administrator sign-in challenge has expired. Sign in again.')
    }

    // The account-level bucket prevents distributed clients from bypassing
    // per-IP/per-challenge limits while guessing a six-digit authenticator code.
    const userVerdict = await hit(`admin-mfa:verify:user:${challenge.userId}`, 10, VERIFY_WINDOW_MS)
    if (!userVerdict.ok) {
      return jsonError(429, 'Too many verification attempts. Sign in again after the waiting period.', undefined, {
        'retry-after': String(userVerdict.retryAfterSeconds),
      })
    }

    const credential = await db.adminMfa.findUnique({ where: { userId: challenge.userId } })
    if (!credential?.enabledAt) {
      await clearAdminMfaChallengeCookie()
      return jsonError(401, 'Administrator MFA is not configured. Sign in again.')
    }

    let totpCounter: number | null = null
    let recoveryHash: string | null = null
    try {
      const normalizedCode = code.trim()
      totpCounter = matchingTotpCounter(decryptTotpSecret(credential.secretEncrypted), normalizedCode)
      if (totpCounter === null) {
        const recoveryCode = normalizeRecoveryCode(normalizedCode)
        if (recoveryCode) recoveryHash = hashRecoveryCode(challenge.userId, recoveryCode)
      }
    } catch (error) {
      console.error('[admin-mfa] authenticator verification could not decrypt stored secret:', error instanceof Error ? error.name : 'unknown error')
      return jsonError(503, 'Administrator verification is temporarily unavailable. Please contact the platform owner.')
    }

    if (totpCounter === null && !recoveryHash) {
      return jsonError(401, 'That code is not valid. Check your authenticator or use an unused recovery code.')
    }

    const sessionToken = randomBytes(32).toString('hex')
    const expiresAt = new Date(now.getTime() + ADMIN_MFA_SESSION_TTL_MS)
    const sessionId = hashSessionToken(sessionToken)

    const accepted = await db.$transaction(async (tx) => {
      const claimed = await tx.adminMfaChallenge.deleteMany({
        where: { tokenHash: challengeHash, userId: challenge.userId, expiresAt: { gt: now } },
      })
      if (claimed.count !== 1) return false

      const activeUser = await tx.user.findUnique({
        where: { id: challenge.userId },
        select: { suspendedAt: true },
      })
      if (!activeUser || activeUser.suspendedAt) return false

      if (totpCounter !== null) {
        const advanced = await tx.adminMfa.updateMany({
          where: {
            userId: challenge.userId,
            enabledAt: { not: null },
            secretEncrypted: credential.secretEncrypted,
            OR: [
              { lastTotpCounter: null },
              { lastTotpCounter: { lt: totpCounter } },
            ],
          },
          data: { lastTotpCounter: totpCounter },
        })
        if (advanced.count !== 1) return false
      } else if (recoveryHash) {
        const consumed = await tx.adminMfaRecoveryCode.updateMany({
          where: { userId: challenge.userId, codeHash: recoveryHash, usedAt: null },
          data: { usedAt: now },
        })
        if (consumed.count !== 1) return false
        const actorRef = await auditActorRef(tx, challenge.userId)
        await tx.auditLog.create({
          data: {
            actorRef,
            action: 'ADMIN_MFA_RECOVERY_CODE_USED',
            targetType: 'USER',
            targetId: challenge.userId,
            metadata: { usedAt: now.toISOString() },
          },
        })
      }

      await tx.session.create({
        data: {
          id: sessionId,
          userId: challenge.userId,
          authMethod: 'PASSWORD',
          mfaVerifiedAt: now,
          createdAt: now,
          expiresAt,
        },
      })

      const actorRef = await auditActorRef(tx, challenge.userId)
      await tx.auditLog.create({
        data: {
          actorRef,
          action: 'ADMIN_MFA_VERIFIED',
          targetType: 'USER',
          targetId: challenge.userId,
          metadata: {
            method: totpCounter !== null ? 'TOTP' : 'RECOVERY_CODE',
            verifiedAt: now.toISOString(),
          },
        },
      })
      return true
    })

    await clearAdminMfaChallengeCookie()
    if (!accepted) {
      return jsonError(401, 'That code is not valid or has already been used. Sign in again and retry.')
    }
    await setSessionCookie(sessionToken, expiresAt)
    return jsonOk({
      authenticated: true,
      user: {
        id: challenge.user.id,
        name: challenge.user.name,
        phone: challenge.user.phone,
        country: challenge.user.country,
        createdAt: challenge.user.createdAt.toISOString(),
        isAdmin: true,
      },
      ...(bearerAuthEnabled() ? { sessionToken } : {}),
    })
  })
}
