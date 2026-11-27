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

export const PUSH_DELIVERY_MAX_ATTEMPTS = 4
export const PUSH_DELIVERY_RETRY_DELAY_MS = 15 * 60_000

function pushDestination(actionUrl: string | null): string {
  if (actionUrl?.startsWith('/#/')) return actionUrl
  if (actionUrl) {
    try {
      const destination = new URL(actionUrl)
      if (
        destination.origin === 'https://mudaala.store'
        && /^\/sale-confirmation\/[A-Za-z0-9_-]{40,50}$/.test(destination.pathname)
      ) return destination.pathname
    } catch {
      // Invalid or external notification destinations fall back to the inbox.
    }
  }
  return '/#/notifications'
}

export type PushDeliveryResult = {
  subscriptions: number
  accepted: number
  rejected: number
  removed: number
  status: 'DELIVERED' | 'PARTIAL' | 'FAILED' | 'NO_SUBSCRIPTIONS' | 'NOT_CLAIMED'
}

export async function deliverPushNotification(userId: string, notification: NotificationForPush): Promise<PushDeliveryResult> {
  const now = new Date()
  const leaseUntil = new Date(now.getTime() + 30_000)
  // Claim before contacting any provider. A competing cron invocation cannot
  // send the same notification while this lease is active.
  const claim = await db.notification.updateMany({
    where: {
      id: notification.id,
      userId,
      read: false,
      archivedAt: null,
      dismissedAt: null,
      completedAt: null,
      snoozedUntil: null,
      OR: [
        {
          pushDeliveryStatus: 'NOT_ATTEMPTED',
          pushDeliveryAttempts: { lt: PUSH_DELIVERY_MAX_ATTEMPTS },
          OR: [
            { pushLastAttemptAt: null },
            { pushLastAttemptAt: { lte: new Date(now.getTime() - PUSH_DELIVERY_RETRY_DELAY_MS) } },
          ],
        },
        {
          pushDeliveryStatus: { in: ['FAILED', 'PARTIAL'] },
          pushDeliveryAttempts: { lt: PUSH_DELIVERY_MAX_ATTEMPTS },
          pushLastAttemptAt: { lte: new Date(now.getTime() - PUSH_DELIVERY_RETRY_DELAY_MS) },
        },
      ],
      AND: [{ OR: [{ pushDeliveryLeaseUntil: null }, { pushDeliveryLeaseUntil: { lt: now } }] }],
    },
    data: {
      pushDeliveryAttempts: { increment: 1 },
      pushLastAttemptAt: now,
      pushDeliveredAt: null,
      pushLastError: null,
      pushDeliveryLeaseUntil: leaseUntil,
    },
  })
  if (claim.count !== 1) {
    return { subscriptions: 0, accepted: 0, rejected: 0, removed: 0, status: 'NOT_CLAIMED' }
  }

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
      url: pushDestination(notification.actionUrl),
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
  const completedAt = new Date()
  await db.notification.updateMany({
    where: { id: notification.id, userId, pushDeliveryLeaseUntil: leaseUntil },
    data: {
      pushDeliveryStatus: status,
      pushDeliveryLeaseUntil: null,
      ...(accepted > 0 ? { pushDeliveredAt: completedAt } : {}),
      pushLastError: status === 'PARTIAL' || status === 'FAILED'
        ? 'One or more push destinations did not accept delivery.'
        : null,
    },
  })
  return { subscriptions: subscriptions.length, accepted, rejected, removed, status }
}
