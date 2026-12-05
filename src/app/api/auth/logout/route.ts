import { route, jsonOk } from '@/lib/api'
import { clearSessionCookie, getCurrentSessionToken } from '@/lib/auth'
import { hashSessionToken, isLegacySessionToken } from '@/lib/session-token'
import { db } from '@/lib/db'

export async function POST() {
  return route(async () => {
    // Revoke the hashed representation and the legacy plaintext representation
    // during the rolling migration. Only this browser/device session is removed.
    const token = await getCurrentSessionToken()
    if (token) {
      const alternatives: Array<{ tokenHash?: string; id?: string }> = [{ tokenHash: hashSessionToken(token) }]
      if (isLegacySessionToken(token)) alternatives.push({ id: token })
      await db.session.deleteMany({ where: { OR: alternatives } })
    }
    await clearSessionCookie()
    return jsonOk({ ok: true })
  })
}
