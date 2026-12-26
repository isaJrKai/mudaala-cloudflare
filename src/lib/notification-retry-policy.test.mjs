import { describe, expect, it } from 'bun:test'
import { canRetryNotificationNow } from './notification-retry-policy'

describe('notification retry timing', () => {
  const night = new Date('2026-12-26T22:00:00.000Z') // 01:00 in Kampala
  const day = new Date('2026-12-26T07:00:00.000Z') // 10:00 in Kampala

  it('does not defer transactional SYSTEM notifications during quiet hours', () => {
    expect(canRetryNotificationNow('SYSTEM', night, 'Africa/Kampala')).toBe(true)
  })
  it('keeps Growth and Social retries inside the existing local-time send window', () => {
    expect(canRetryNotificationNow('GROWTH', night, 'Africa/Kampala')).toBe(false)
    expect(canRetryNotificationNow('SOCIAL', night, 'Africa/Kampala')).toBe(false)
    expect(canRetryNotificationNow('GROWTH', day, 'Africa/Kampala')).toBe(true)
  })
  it('falls back to Kampala for an invalid timezone', () => {
    expect(canRetryNotificationNow('GROWTH', night, 'Not/A_Real_Zone')).toBe(false)
  })
})
