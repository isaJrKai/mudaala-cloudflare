import { db } from '@/lib/db'
import { sendWebPush, type PushPayload } from '@/lib/web-push'

type NotificationForPush = {
  id: string
  title: string
  body: string
  actionUrl: string | null
  actionLabel: string | null
  priority: string
}

export type PushDeliveryResult = {
  subscriptions: number
  accepted: number
  rejected: number
  removed: number
  status: 'DELIVERED' | 'PARTIAL' | 'FAILED' | 'NO_SUBSCRIPTIONS'
}

export async function deliverPushNotification(userId: string, notification: NotificationForPush): Promise<PushDeliveryResult> {
  const subscriptions = await db.pushSubscription.findMany({
    where: { userId },
    select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true },
  })
  let accepted = 0
  let rejected = 0
  let removed = 0

  if (subscriptions.length > 0) {
    const payload: PushPayload = {
      title: notification.title,
      body: notification.body,
      url: notification.actionUrl?.startsWith('/#/') ? notification.actionUrl : '/#/notifications',
      notificationId: notification.id,
      actionLabel: notification.actionLabel || 'Open Mudaala',
      priority: notification.priority === 'HIGH' ? 'HIGH' : 'NORMAL',
    }
    await Promise.all(subscriptions.map(async (subscription) => {
      try {
        const result = await sendWebPush(subscription, payload)
        if ('skipped' in result) {
          rejected++
          return
        }
        if (result.status === 404 || result.status === 410) {
          const deletion = await db.pushSubscription.deleteMany({ where: { id: subscription.id, userId } })
          removed += deletion.count
          return
        }
        if (result.ok) accepted++
        else {
          rejected++
          console.warn('[growth-coach] push provider rejected delivery', { status: result.status })
        }
      } catch (error) {
        rejected++
        console.warn('[growth-coach] push delivery failed', error instanceof Error ? error.message : 'unknown error')
      }
    }))
  }

  const status: PushDeliveryResult['status'] = subscriptions.length === 0 || (accepted === 0 && removed === subscriptions.length)
    ? 'NO_SUBSCRIPTIONS'
    : rejected === 0
      ? 'DELIVERED'
      : accepted > 0
        ? 'PARTIAL'
        : 'FAILED'
  const now = new Date()
  await db.notification.updateMany({
    where: { id: notification.id, userId },
    data: {
      pushDeliveryStatus: status,
      pushDeliveryAttempts: { increment: 1 },
      pushLastAttemptAt: now,
      ...(accepted > 0 ? { pushDeliveredAt: now } : {}),
      pushLastError: status === 'PARTIAL' || status === 'FAILED'
        ? 'One or more push destinations did not accept delivery.'
        : null,
    },
  })
  return { subscriptions: subscriptions.length, accepted, rejected, removed, status }
}
