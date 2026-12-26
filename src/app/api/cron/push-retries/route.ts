import { headers } from 'next/headers'
import { route, jsonOk, jsonError } from '@/lib/api'
import { db } from '@/lib/db'
import { matchesCronSecret } from '@/lib/cron-auth'
import { PUSH_DELIVERY_MAX_ATTEMPTS, PUSH_DELIVERY_RETRY_DELAY_MS } from '@/lib/push-delivery'
import { dispatchNotificationPush } from '@/lib/notification-dispatcher'
import { pushRetryWhere } from '@/lib/notification-policy'
import { canRetryNotificationNow } from '@/lib/notification-retry-policy'
import { mapWithConcurrency, ENQUIRY_DELIVERY_CONCURRENCY } from '@/lib/enquiry-delivery-policy'

const PUSH_RETRY_BATCH_SIZE = 100

/** Bounded, retryable browser-push delivery for Growth, Social and transactional System alerts. */
export async function POST() {
  return route(async () => {
    const hdrs = await headers()
    const configured = process.env.CRON_SECRET
    if (!configured) return jsonError(503, 'Push retry endpoint is not configured.')
    if (!matchesCronSecret(hdrs.get('x-cron-secret'), configured)) {
      return jsonError(403, 'Invalid cron secret')
    }

    const now = new Date()
    const select = {
      id: true,
      userId: true,
      title: true,
      body: true,
      actionUrl: true,
      actionLabel: true,
      priority: true,
      pushTag: true,
      category: true,
      user: { select: { timezone: true } },
    } as const
    const retryBase = pushRetryWhere(now, PUSH_DELIVERY_MAX_ATTEMPTS, PUSH_DELIVERY_RETRY_DELAY_MS)
    // Reserve capacity for transactional notifications so a large quiet-hour
    // Growth/Social backlog cannot occupy the entire batch and starve orders.
    const systemCandidates = await db.notification.findMany({
      where: { ...retryBase, category: 'SYSTEM' },
      orderBy: [{ pushLastAttemptAt: 'asc' }, { id: 'asc' }],
      take: PUSH_RETRY_BATCH_SIZE,
      select,
    })
    const promotionalCandidates = systemCandidates.length >= PUSH_RETRY_BATCH_SIZE
      ? []
      : await db.notification.findMany({
          where: { ...retryBase, category: { in: ['GROWTH', 'SOCIAL'] } },
          orderBy: [{ pushLastAttemptAt: 'asc' }, { id: 'asc' }],
          take: PUSH_RETRY_BATCH_SIZE - systemCandidates.length,
          select,
        })
    const candidates = [...systemCandidates, ...promotionalCandidates]
    const due = candidates.filter((notification) =>
      canRetryNotificationNow(notification.category, now, notification.user.timezone || 'Africa/Kampala'),
    )
    const results = await mapWithConcurrency(due, ENQUIRY_DELIVERY_CONCURRENCY, (notification) =>
      dispatchNotificationPush(notification.userId, notification, 'scheduled-push-retry'),
    )
    return jsonOk({
      checked: candidates.length,
      eligible: due.length,
      delivered: results.filter((result) => result?.status === 'DELIVERED').length,
      partial: results.filter((result) => result?.status === 'PARTIAL').length,
      failed: results.filter((result) => result?.status === 'FAILED').length,
      noSubscriptions: results.filter((result) => result?.status === 'NO_SUBSCRIPTIONS').length,
      notClaimed: results.filter((result) => result === null || result.status === 'NOT_CLAIMED').length,
    })
  })
}
