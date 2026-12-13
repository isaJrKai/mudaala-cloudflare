/**
 * Marketplace demand is an aggregate of search events, not distinct buyers.
 * Suppress low-volume words in the seller UI to reduce the chance of exposing
 * an individual or uncommon search.
 */
export const MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW = 5
export const MARKETPLACE_DEMAND_RETENTION_DAYS = 90

export function filterThresholdedMarketplaceDemand<T extends { searches: number }>(rows: T[]): T[] {
  return rows.filter((row) =>
    Number.isSafeInteger(row.searches) && row.searches >= MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW,
  )
}
