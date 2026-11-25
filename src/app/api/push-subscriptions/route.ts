import { z } from 'zod'
import { ApiError, jsonOk, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { assertVapidKeyPair } from '@/lib/web-push'

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine((value) => {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false
    const host = url.hostname.toLowerCase()
    return host === 'fcm.googleapis.com'
      || host === 'android.googleapis.com'
      || host === 'updates.push.services.mozilla.com'
      || host === 'push.services.mozilla.com'
      || host.endsWith('.push.services.mozilla.com')
      || host === 'web.push.apple.com'
      || host.endsWith('.push.apple.com')
      || host === 'notify.windows.com'
      || host.endsWith('.notify.windows.com')
  }, 'Unsupported browser push service'),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]+$/).min(80).max(100),
    auth: z.string().regex(/^[A-Za-z0-9_-]+$/).min(16).max(32),
  }),
  expirationTime: z.number().int().positive().nullable().optional(),
})

export async function GET() {
  return route(async () => {
    await requireUser('Sign in to enable device notifications')
    const publicKey = (process.env.VAPID_PUBLIC_KEY_SECRET || process.env.VAPID_PUBLIC_KEY)
    const privateJwkText = process.env.VAPID_PRIVATE_JWK
    if (!publicKey || !privateJwkText) {
      throw new ApiError(503, 'Device alerts are not configured on the server: a VAPID key is missing.')
    }
    let privateJwk: JsonWebKey
    try {
      privateJwk = JSON.parse(privateJwkText) as JsonWebKey
    } catch {
      throw new ApiError(503, 'Device alerts are not configured on the server: the private VAPID key is invalid.')
    }
    try {
      await assertVapidKeyPair(privateJwk, publicKey)
    } catch {
      throw new ApiError(503, 'Device alerts are not configured on the server: the VAPID key pair failed validation.')
    }
    return jsonOk({ publicKey })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to enable device notifications')
    const publicKey = (process.env.VAPID_PUBLIC_KEY_SECRET || process.env.VAPID_PUBLIC_KEY)
    const privateJwkText = process.env.VAPID_PRIVATE_JWK
    if (!publicKey || !privateJwkText) {
      throw new ApiError(503, 'Device notifications are not configured yet')
    }
    try {
      await assertVapidKeyPair(JSON.parse(privateJwkText) as JsonWebKey, publicKey)
    } catch {
      throw new ApiError(503, 'Device notifications are not configured yet')
    }
    const body = await request.json().catch(() => {
      throw new ApiError(400, 'Send a valid push subscription')
    })
    const parsed = subscriptionSchema.safeParse(body)
    if (!parsed.success) throw new ApiError(400, 'Invalid browser push subscription')
    const { endpoint, keys, expirationTime } = parsed.data
    const subscription = await db.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId: user.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        expirationTime: expirationTime ? new Date(expirationTime) : null,
        userAgent: request.headers.get('user-agent')?.slice(0, 240) ?? null,
      },
      update: {
        userId: user.id,
        p256dh: keys.p256dh,
        auth: keys.auth,
        expirationTime: expirationTime ? new Date(expirationTime) : null,
        userAgent: request.headers.get('user-agent')?.slice(0, 240) ?? null,
      },
      select: { id: true },
    })
    return jsonOk({ subscribed: true, subscriptionId: subscription.id }, 201)
  })
}

export async function DELETE(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to manage device notifications')
    const body = await request.json().catch(() => {
      throw new ApiError(400, 'Send a valid push subscription')
    })
    if (typeof body !== 'object' || body === null || !('endpoint' in body) || typeof body.endpoint !== 'string') {
      throw new ApiError(400, 'Subscription endpoint is required')
    }
    const deleted = await db.pushSubscription.deleteMany({
      where: { userId: user.id, endpoint: body.endpoint },
    })
    return jsonOk({ unsubscribed: deleted.count > 0 })
  })
}
