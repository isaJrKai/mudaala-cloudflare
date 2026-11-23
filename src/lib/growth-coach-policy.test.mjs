import { describe, expect, it } from 'bun:test'
import {
  GROWTH_COACH_DAILY_CAP,
  canCreateGrowthCoachNotification,
  isGrowthCoachQuietHour,
} from './growth-coach-policy'

describe('Growth Coach notification safeguards', () => {
  it('keeps the fixed routine schedule inside the daytime window', () => {
    for (let hour = 0; hour < 24; hour++) {
      expect(isGrowthCoachQuietHour(hour)).toBe(hour < 8 || hour > 18)
    }
  })

  it('treats invalid local hours as quiet rather than sending', () => {
    expect(isGrowthCoachQuietHour(-1)).toBe(true)
    expect(isGrowthCoachQuietHour(24)).toBe(true)
    expect(isGrowthCoachQuietHour(8.5)).toBe(true)
  })

  it('suppresses duplicate action keys', () => {
    const seen = new Set(['growth:2026-11-23:add-first-product'])
    expect(canCreateGrowthCoachNotification(1, seen, 'growth:2026-11-23:add-first-product')).toBe(false)
    expect(canCreateGrowthCoachNotification(1, seen, 'growth:2026-11-23:add-photos')).toBe(true)
  })

  it('stops at the daily cap', () => {
    const seen = new Set()
    expect(canCreateGrowthCoachNotification(GROWTH_COACH_DAILY_CAP - 1, seen, 'one')).toBe(true)
    expect(canCreateGrowthCoachNotification(GROWTH_COACH_DAILY_CAP, seen, 'two')).toBe(false)
    expect(canCreateGrowthCoachNotification(GROWTH_COACH_DAILY_CAP + 1, seen, 'three')).toBe(false)
  })
})
