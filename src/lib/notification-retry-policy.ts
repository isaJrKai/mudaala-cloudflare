import { isGrowthCoachQuietHour } from './growth-coach-policy'

function localHour(now: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    const hour = Number(parts.find((part) => part.type === 'hour')?.value)
    return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 12
  } catch {
    return localHour(now, 'Africa/Kampala')
  }
}

/** Transactional SYSTEM alerts are never delayed by quiet hours. */
export function canRetryNotificationNow(category: string, now: Date, timezone: string): boolean {
  if (category === 'SYSTEM') return true
  return !isGrowthCoachQuietHour(localHour(now, timezone))
}
