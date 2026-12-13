export const MARKETPLACE_DEMAND_MIN_SEARCHES = 5
export const MARKETPLACE_DEMAND_WINDOW_DAYS = 7
export const MARKETPLACE_DEMAND_MAX_TERMS = 8

export type MarketplaceSearchAggregate = {
  term: string
  searches: number
  zeroResultSearches: number
}

export type MarketplaceSearchTrend = MarketplaceSearchAggregate & {
  matchingShops: number
}

/**
 * Only expose repeated marketplace terms. Counts are search events, not people:
 * the aggregation intentionally has no buyer, session or device dimension.
 */
export function visibleMarketplaceSearchTerms(
  rows: MarketplaceSearchAggregate[],
  minimumSearches = MARKETPLACE_DEMAND_MIN_SEARCHES,
  limit = MARKETPLACE_DEMAND_MAX_TERMS,
): MarketplaceSearchAggregate[] {
  return rows
    .filter((row) =>
      typeof row.term === 'string' &&
      row.term.length >= 2 &&
      row.term.length <= 32 &&
      Number.isInteger(row.searches) &&
      row.searches >= minimumSearches &&
      Number.isInteger(row.zeroResultSearches) &&
      row.zeroResultSearches >= 0 &&
      row.zeroResultSearches <= row.searches,
    )
    .sort((a, b) => b.searches - a.searches || a.term.localeCompare(b.term))
    .slice(0, Math.max(0, Math.min(limit, MARKETPLACE_DEMAND_MAX_TERMS)))
}
