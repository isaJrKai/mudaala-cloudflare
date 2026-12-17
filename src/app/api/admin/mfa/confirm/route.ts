import { z } from 'zod'
import { route, jsonError, jsonOk, parseBody } from '@/lib/api'
import { db } from '@/lib/db'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { getCurrentSessionToken, setSessionCookie } from '@/lib/auth'
import { auditActorRef } from '@/lib/audit'
import { requireAdminMfaSetupSession } from '@/lib/admin'
import {
  ADMIN_MFA_SESSION_TTL_MS,
  decryptTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  matchingTotpCounter,
} from '@/lib/admin-mfa'

const schema = z.object({ code: z.string().regex(/^\d{6}$/) })

const CONFIRM_WINDOW_MS = 15 * 60 * 1000

export async function POST(request: Request) {
  return route(async () => {
    const session = await requireAdminMfaSetupSession()
    const ip = getClientIp(request)
    const [ipVerdict, userVerdict] = await Promise.all([
      hit(`admin-mfa:confirm:ip:${ip}`, 5, CONFIRM_WINDOW_MS),
      hit(`admin-mfa:confirm:user:${session.user.id}`, 5, CONFIRM_WINDOW_MS),
    ])
    const blocked = !ipVerdict.ok ? ipVerdict : !userVerdict.ok ? userVerdict : null
    if (blocked) {
      return jsonError(429, 'Too many setup verification attempts. Please try again later.', undefined, {
        'retry-after': String(blocked.retryAfterSeconds),
      })
    }

    const { code } = await parseBody(request, schema)
    const credential = await db.adminMfa.findUnique({ where: { userId: session.user.id } })
    if (!credential || credential.enabledAt) {
      return jsonError(409, 'Start a new administrator MFA setup before confirming.')
    }

    let counter: number | null
    try {
      counter = matchingTotpCounter(decryptTotpSecret(credential.secretEncrypted), code)
    } catch (error) {
      console.error('[admin-mfa] setup verification could not decrypt pending secret:', error instanceof Error ? error.name : 'unknown error')
      return jsonError(503, 'Administrator MFA setup is temporarily unavailable.')
    }
    if (counter === null) return jsonError(401, 'That authenticator code is not valid. Check the app and try again.')

    const recoveryCodes = generateRecoveryCodes()
    const recoveryRows = recoveryCodes.map((value) => ({
      userId: session.user.id,
      codeHash: hashRecoveryCode(session.user.id, value),
    }))
    const now = new Date()
    const expiresAt = new Date(now.getTime() + ADMIN_MFA_SESSION_TTL_MS)
    const transactionResult = await db.$transaction(async (tx) => {
      const activated = await tx.adminMfa.updateMany({
        where: {
          userId: session.user.id,
          enabledAt: null,
          secretEncrypted: credential.secretEncrypted,
        },
        data: { enabledAt: now, lastTotpCounter: counter },
      })
      if (activated.count !== 1) throw new Error('ADMIN_MFA_SETUP_ALREADY_CHANGED')

      await tx.adminMfaRecoveryCode.deleteMany({ where: { userId: session.user.id } })
      await tx.adminMfaRecoveryCode.createMany({ data: recoveryRows })

      const verified = await tx.session.updateMany({
        where: {
          id: session.id,
          userId: session.user.id,
          mfaVerifiedAt: null,
          expiresAt: { gt: now },
        },
        data: { mfaVerifiedAt: now, expiresAt },
      })
      if (verified.count !== 1) throw new Error('ADMIN_MFA_SETUP_SESSION_EXPIRED')

      await tx.session.deleteMany({
        where: { userId: session.user.id, NOT: { id: session.id } },
      })

      const actorRef = await auditActorRef(tx, session.user.id)
      await tx.auditLog.create({
        data: {
          actorRef,
          action: 'ADMIN_MFA_ENROLLED',
          targetType: 'USER',
          targetId: session.user.id,
          metadata: { recoveryCodesIssued: recoveryCodes.length, enrolledAt: now.toISOString() },
        },
      })
      return { ok: true as const }
    }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : ''
      if (message === 'ADMIN_MFA_SETUP_ALREADY_CHANGED' || message === 'ADMIN_MFA_SETUP_SESSION_EXPIRED') {
        return { ok: false as const }
      }
      throw error
    })

    if (!transactionResult.ok) {
      return jsonError(409, 'Your setup session changed or expired. Sign in again and restart administrator MFA setup.')
    }

    const token = await getCurrentSessionToken()
    if (token) await setSessionCookie(token, expiresAt)
    return jsonOk({
      enabled: true,
      recoveryCodes,
      recoveryCodeCount: recoveryCodes.length,
    })
  })
}
