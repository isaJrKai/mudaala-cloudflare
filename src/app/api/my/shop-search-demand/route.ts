import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { hit } from '@/lib/rate-limit'

/** Repeated search phrases from this seller's own public shop only. */
export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const verdict = await hit('shop-search-demand:user:' + user.id, 60, 60_000)
    if (!verdict.ok) throw new ApiError(429, 'Please wait before checking shop searches again.')

    const sinceDay = ugandaCalendarDayOffset(6)
    const rows = await db.shopSearchTermDaily.groupBy({
      by: ['term'],
      where: { ownerId: user.id, day: { gte: sinceDay } },
      _sum: { searches: true, zeroResultSearches: true, contactClicks: true },
      orderBy: [{ _sum: { searches: 'desc' } }, { term: 'asc' }],
      take: 20,
    })

    return jsonOk({
      days: 7,
      terms: rows
        .filter((row) => (row._sum.searches ?? 0) >= 2)
        .slice(0, 5)
        .map((row) => ({
          term: row.term,
          searches: row._sum.searches ?? 0,
          zeroResultSearches: row._sum.zeroResultSearches ?? 0,
          contactClicks: row._sum.contactClicks ?? 0,
        })),
    })
  })
}
