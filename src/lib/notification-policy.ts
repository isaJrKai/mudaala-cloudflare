export type NotificationLifecycleSnapshot = {
  read: boolean
  archivedAt: Date | string | null
  dismissedAt: Date | string | null
  completedAt: Date | string | null
  snoozedUntil: Date | string | null
}

export function isActiveNotificationForDelivery(notification: NotificationLifecycleSnapshot): boolean {
  return !notification.read
    && notification.archivedAt == null
    && notification.dismissedAt == null
    && notification.completedAt == null
    && notification.snoozedUntil == null
}

export function canReactivateSnoozedNotification(
  notification: NotificationLifecycleSnapshot,
  now: Date,
): boolean {
  return notification.snoozedUntil != null
    && new Date(notification.snoozedUntil).getTime() <= now.getTime()
    && notification.archivedAt == null
    && notification.dismissedAt == null
    && notification.completedAt == null
}

export function activeNotificationDeliveryWhere() {
  return {
    read: false,
    archivedAt: null,
    dismissedAt: null,
    completedAt: null,
    snoozedUntil: null,
  }
}

export function dueSnoozeWhere(now: Date) {
  return {
    snoozedUntil: { lte: now },
    archivedAt: null,
    dismissedAt: null,
    completedAt: null,
  }
}

/**
 * Deliver recent Growth and Social notifications even when their producer
 * did not call the push provider directly. This closes gaps between durable
 * in-app notification creation and device delivery. The 24-hour horizon lets
 * alerts wait through merchant-local quiet hours without replaying old history.
 * Previously attempted deliveries use the bounded retry branch below.
 */
export function pushRetryWhere(now: Date, maxAttempts: number, retryDelayMs: number) {
  return {
    category: { in: ['GROWTH', 'SOCIAL'] },
    ...activeNotificationDeliveryWhere(),
    createdAt: { gte: new Date(now.getTime() - 48 * 60 * 60_000) },
    OR: [
      {
        // First attempt for a recent notification. The delivery lease makes
        // this safe when an event producer and cron sweep race each other.
        pushDeliveryStatus: 'NOT_ATTEMPTED',
        pushDeliveryAttempts: 0,
        createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60_000) },
      },
      {
        pushDeliveryStatus: { in: ['FAILED', 'PARTIAL'] },
        pushDeliveryAttempts: { gt: 0, lt: maxAttempts },
        pushLastAttemptAt: { lte: new Date(now.getTime() - retryDelayMs) },
      },
      {
        // A Worker may stop after claiming the send but before saving its
        // result. A nonzero attempt and expired retry delay identify that case.
        pushDeliveryStatus: 'NOT_ATTEMPTED',
        pushDeliveryAttempts: { gt: 0, lt: maxAttempts },
        pushLastAttemptAt: { lte: new Date(now.getTime() - retryDelayMs) },
      },
    ],
  }
}
