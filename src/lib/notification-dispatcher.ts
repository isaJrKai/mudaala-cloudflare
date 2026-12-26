import { deliverPushNotification, type PushDeliveryResult } from '@/lib/push-delivery'
export type NotificationPushIntent = Parameters<typeof deliverPushNotification>[1]

/** Persisted Notification rows remain authoritative; this dispatches their leased browser-push transport. */
export async function dispatchNotificationPush(
  userId: string,
  notification: NotificationPushIntent,
  source: string,
): Promise<PushDeliveryResult | null> {
  try {
    return await deliverPushNotification(userId, notification)
  } catch (error) {
    console.warn('[notifications] push dispatch failed', {
      source,
      error: error instanceof Error ? error.name : 'unknown',
    })
    return null
  }
}
