import { route, jsonOk } from '@/lib/api'
import { clearSessionCookie, getCurrentSessionToken } from '@/lib/auth'
import { hashSessionToken } from '@/lib/session-token'
import { db } from '@/lib/db'

export async function POST() {
  return route(async () => {
    // Revoke the hashed representation and the legacy plaintext representation
    // during the rolling migration. Only this browser/device session is removed.
    const token = await getCurrentSessionToken()
    if (token) {
      await db.session.deleteMany({ where: { id: { in: [hashSessionToken(token), token] } } })
    }
    await clearSessionCookie()
    return jsonOk({ ok: true })
  })
}
