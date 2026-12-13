import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { getListingSearchWhereGroups } from '@/lib/listings'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { hit } from '@/lib/rate-limit'
import { filterThresholdedMarketplaceDemand, MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW } from '@/lib/marketplace-demand'

const MAX_TERMS_TO_SHOW = 5
const MAX_SHOPS_TO_COUNT = 100

/**
 * Seller-only, thresholded market demand. Counts are search events, not unique
 * buyers. Matching shops are counted from active public offers at read time.
 */
export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const verdict = await hit(`marketplace-demand:user:${user.id}`, 60, 60_000)
    if (!verdict.ok) {
      throw new ApiError(429, 'Please wait before checking market demand again.')
    }

    const sinceDay = ugandaCalendarDayOffset(6)
    const aggregates = await db.marketplaceSearchTermDaily.groupBy({
      by: ['term'],
      where: { day: { gte: sinceDay } },
      _sum: { searches: true, zeroResultSearches: true },
      orderBy: [{ _sum: { searches: 'desc' } }, { term: 'asc' }],
      take: 20,
    })

    const eligible = filterThresholdedMarketplaceDemand(aggregates.map((row) => ({
      term: row.term,
      searches: row._sum.searches ?? 0,
      zeroResultSearches: row._sum.zeroResultSearches ?? 0,
    }))).slice(0, MAX_TERMS_TO_SHOW)

    const now = new Date()
    const terms = await Promise.all(eligible.map(async (row) => {
      const matchingShops = await db.listing.groupBy({
        by: ['userId'],
        where: {
          ...activePublicOfferWhere(now),
          AND: getListingSearchWhereGroups(row.term, false),
        },
        orderBy: { userId: 'asc' },
        take: MAX_SHOPS_TO_COUNT + 1,
      })
      return {
        ...row,
        activeShopsWithOffer: Math.min(matchingShops.length, MAX_SHOPS_TO_COUNT),
        activeShopsCountCapped: matchingShops.length > MAX_SHOPS_TO_COUNT,
      }
    }))

    return jsonOk({
      days: 7,
      minimumSearches: MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW,
      terms,
    })
  })
}
