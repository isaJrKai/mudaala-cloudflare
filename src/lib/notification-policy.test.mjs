import { describe, expect, it } from 'bun:test'
import {
  activeNotificationDeliveryWhere,
  canReactivateSnoozedNotification,
  dueSnoozeWhere,
  isActiveNotificationForDelivery,
  pushRetryWhere,
} from './notification-policy'

const active = {
  read: false,
  archivedAt: null,
  dismissedAt: null,
  completedAt: null,
  snoozedUntil: null,
}

describe('notification lifecycle delivery policy', () => {
  it('allows only unread, active, unsnoozed alerts into device delivery', () => {
    expect(isActiveNotificationForDelivery(active)).toBe(true)
    for (const change of [
      { read: true },
      { archivedAt: new Date() },
      { dismissedAt: new Date() },
      { completedAt: new Date() },
      { snoozedUntil: new Date(Date.now() + 60_000) },
    ]) {
      expect(isActiveNotificationForDelivery({ ...active, ...change })).toBe(false)
    }
    expect(activeNotificationDeliveryWhere()).toEqual({
      read: false, archivedAt: null, dismissedAt: null, completedAt: null, snoozedUntil: null,
    })
  })

  it('reactivates due snoozes only while the notification remains active', () => {
    const now = new Date('2026-11-27T12:00:00.000Z')
    expect(canReactivateSnoozedNotification({ ...active, read: true, snoozedUntil: new Date('2026-11-27T11:59:00.000Z') }, now)).toBe(true)
    expect(canReactivateSnoozedNotification({ ...active, read: true, snoozedUntil: new Date('2026-11-27T12:01:00.000Z') }, now)).toBe(false)
    expect(canReactivateSnoozedNotification({ ...active, read: true, archivedAt: now, snoozedUntil: new Date('2026-11-27T11:00:00.000Z') }, now)).toBe(false)
    expect(canReactivateSnoozedNotification({ ...active, read: true, completedAt: now, snoozedUntil: new Date('2026-11-27T11:00:00.000Z') }, now)).toBe(false)
    expect(dueSnoozeWhere(now)).toEqual({
      snoozedUntil: { lte: now }, archivedAt: null, dismissedAt: null, completedAt: null,
    })
  })

  it('retries only previously attempted, active Growth and Social pushes', () => {
    const now = new Date('2026-11-27T12:00:00.000Z')
    const where = pushRetryWhere(now, 4, 15 * 60_000)
    expect(where.category).toEqual({ in: ['GROWTH', 'SOCIAL'] })
    expect(where.read).toBe(false)
    expect(where.archivedAt).toBeNull()
    expect(where.dismissedAt).toBeNull()
    expect(where.completedAt).toBeNull()
    expect(where.snoozedUntil).toBeNull()
    expect(where.createdAt.gte.toISOString()).toBe('2026-11-25T12:00:00.000Z')
    expect(where.OR[0]).toEqual({ pushDeliveryStatus: 'NOT_ATTEMPTED', pushDeliveryAttempts: 0, createdAt: { gte: new Date('2026-11-26T12:00:00.000Z') } })
    expect(where.OR[1].pushDeliveryAttempts).toEqual({ gt: 0, lt: 4 })
    expect(where.OR[2].pushDeliveryStatus).toBe('NOT_ATTEMPTED')
    expect(where.OR[2].pushDeliveryAttempts).toEqual({ gt: 0, lt: 4 })
    expect(where.OR[2].pushLastAttemptAt.lte.toISOString()).toBe('2026-11-27T11:45:00.000Z')
  })
})
