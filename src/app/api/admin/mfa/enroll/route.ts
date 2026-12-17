import { randomBytes } from 'node:crypto'
import { route, jsonError, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { requireAdminMfaSetupSession } from '@/lib/admin'
import {
  createTotpUri,
  encryptTotpSecret,
  generateTotpSecret,
} from '@/lib/admin-mfa'

export async function POST(request: Request) {
  return route(async () => {
    const session = await requireAdminMfaSetupSession()
    const ip = getClientIp(request)
    const [ipVerdict, userVerdict] = await Promise.all([
      hit(`admin-mfa:enroll:ip:${ip}`, 5, 60 * 60 * 1000),
      hit(`admin-mfa:enroll:user:${session.user.id}`, 3, 60 * 60 * 1000),
    ])
    const blocked = !ipVerdict.ok ? ipVerdict : !userVerdict.ok ? userVerdict : null
    if (blocked) {
      return jsonError(429, 'Too many setup attempts. Please try again later.', undefined, {
        'retry-after': String(blocked.retryAfterSeconds),
      })
    }

    const existing = await db.adminMfa.findUnique({
      where: { userId: session.user.id },
      select: { enabledAt: true },
    })
    if (existing?.enabledAt) {
      return jsonError(409, 'Administrator MFA is already enabled. Sign in again to verify it.')
    }

    const secret = generateTotpSecret()
    const secretEncrypted = encryptTotpSecret(secret)
    await db.adminMfa.upsert({
      where: { userId: session.user.id },
      create: { userId: session.user.id, secretEncrypted },
      update: { secretEncrypted, enabledAt: null, lastTotpCounter: null },
    })
    await db.adminMfaChallenge.deleteMany({ where: { userId: session.user.id } })

    const accountLabel = session.user.email ?? session.user.phone
    return jsonOk({
      secret,
      otpauthUri: createTotpUri(secret, accountLabel),
      manualEntryKey: secret,
    })
  })
}
