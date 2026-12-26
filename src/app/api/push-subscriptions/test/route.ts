import { z } from 'zod'
import { ApiError, jsonOk, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { sendWebPush } from '@/lib/web-push'

const testRequestSchema = z.object({
  endpoint: z.string().url().max(2048).refine((value) => {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  }, 'Invalid device endpoint'),
  confirmReceived: z.boolean().optional(),
})

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to test device notifications')
    const body = await request.json().catch(() => {
      throw new ApiError(400, 'Send a valid device endpoint')
    })
    const parsed = testRequestSchema.safeParse(body)
    if (!parsed.success) throw new ApiError(400, 'Invalid device endpoint')

    // A test can only target a subscription owned by the signed-in account.
    // The browser never chooses a notification body, destination or other user.
    const subscription = await db.pushSubscription.findFirst({
      where: { userId: user.id, endpoint: parsed.data.endpoint },
      select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true, testPushAcceptedAt: true },
    })
    if (!subscription) throw new ApiError(404, 'This device is not connected to your Mudaala account. Turn alerts on again.')

    if (parsed.data.confirmReceived) {
      const acceptedAt = subscription.testPushAcceptedAt?.getTime() ?? 0
      if (!acceptedAt || Date.now() - acceptedAt > 30 * 60 * 1000) {
        throw new ApiError(409, 'Send a fresh test alert, then confirm after it appears on your device.')
      }
      await db.pushSubscription.updateMany({
        where: { id: subscription.id, userId: user.id, endpoint: subscription.endpoint },
        data: { testPushAcknowledgedAt: new Date() },
      })
      return jsonOk({ confirmed: true })
    }

    const limit = await hit('push:test:user:' + user.id, 3, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have sent several test alerts. Please try again later.')

    let result: Awaited<ReturnType<typeof sendWebPush>>
    try {
      result = await sendWebPush(subscription, {
        title: 'Mudaala alerts are working',
        body: 'This is a test alert. Useful shop reminders can now reach this device when Mudaala is closed.',
        url: '/#/notifications',
        notificationId: null,
        actionLabel: 'Open Mudaala',
        priority: 'NORMAL',
      })
    } catch {
      throw new ApiError(502, 'Mudaala could not send the test alert. Check your connection and try again.')
    }

    if ('skipped' in result) {
      throw new ApiError(503, 'Device alerts are temporarily unavailable. Your in-app notification centre still works.')
    }

    if (result.status === 404 || result.status === 410) {
      await db.pushSubscription.deleteMany({ where: { id: subscription.id, userId: user.id } })
      throw new ApiError(410, 'This device connection has expired. Turn device alerts off and on again.')
    }

    if (!result.ok) {
      throw new ApiError(502, 'The browser notification service did not accept the test alert. Check this site’s notification permission and try again.')
    }

    // HTTP acceptance is only the transport stage. Shop readiness remains
    // false until the seller confirms the visible test alert in the UI.
    await db.pushSubscription.updateMany({
      where: { id: subscription.id, userId: user.id, endpoint: subscription.endpoint },
      data: { testPushAcceptedAt: new Date(), testPushAcknowledgedAt: null },
    })
    return jsonOk({ sent: true, confirmationRequired: true })
  })
}
