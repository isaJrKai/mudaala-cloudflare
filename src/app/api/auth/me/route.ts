import { route, jsonOk } from '@/lib/api'
import { getSessionUser, toPublicUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { db } from '@/lib/db'

export async function GET() {
  const response = await route(async () => {
    const user = await getSessionUser()
    if (!user) return jsonOk({ user: null })
    const googleIdentity = await db.googleIdentity.findUnique({
      where: { userId_provider: { userId: user.id, provider: 'google' } },
      select: { id: true },
    })
    return jsonOk({ user: { ...toPublicUser(user), isAdmin: isAdminUser(user), googleLinked: Boolean(googleIdentity) } })
  })

  // Authentication state is private and must never be shared by a browser,
  // intermediary, or CDN cache. Vary also makes cookie-specific semantics explicit.
  response.headers.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
  response.headers.set('CDN-Cache-Control', 'no-store')
  response.headers.set('Vary', 'Cookie, Authorization')
  return response
}
