export const GROWTH_COACH_SCHEDULED_HOURS = [8, 11, 15] as const
export const GROWTH_COACH_INACTIVITY_HOURS = [9, 10, 12, 13, 14, 16, 17, 18] as const
export const GROWTH_COACH_DAILY_CAP = 4

/**
 * Current fixed quiet window: no generated Growth Coach reminders from
 * 19:00 through 07:59 in the merchant's local timezone. A configurable
 * merchant quiet-hours setting is not yet available in the product.
 */
export function isGrowthCoachQuietHour(hour: number): boolean {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return true
  return !GROWTH_COACH_SCHEDULED_HOURS.includes(hour as (typeof GROWTH_COACH_SCHEDULED_HOURS)[number])
    && !GROWTH_COACH_INACTIVITY_HOURS.includes(hour as (typeof GROWTH_COACH_INACTIVITY_HOURS)[number])
}

/** Suppress duplicate day/action keys and respect the daily notification cap. */
export function canCreateGrowthCoachNotification(
  dailyCount: number,
  seenDedupeKeys: ReadonlySet<string>,
  dedupeKey: string,
): boolean {
  return Number.isInteger(dailyCount)
    && dailyCount >= 0
    && dailyCount < GROWTH_COACH_DAILY_CAP
    && !seenDedupeKeys.has(dedupeKey)
}
