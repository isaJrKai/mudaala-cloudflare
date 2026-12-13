import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { getClientIp } from '@/lib/client-ip'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { extractShopSearchTerms } from '@/lib/shop-search-terms'
import { ugandaCalendarDay, ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { getSearchTermGroups } from '@/lib/search'
import {
  MARKETPLACE_DEMAND_MIN_SEARCHES,
  MARKETPLACE_DEMAND_WINDOW_DAYS,
  visibleMarketplaceSearchTerms,
} from '@/lib/marketplace-search-analytics'

const inputSchema = z.object({
  query: z.string().trim().min(2).max(120),
  zeroResults: z.boolean(),
})

/**
 * Record a marketplace search as bounded daily word counters only.
 * Raw query text, buyer identity, IP address, cookie/session and device details
 * are never written to the analytics table.
 */
export async function POST(request: Request) {
  return route(async () => {
    const verdict = await hit(
      `marketplace-search-analytics:ip:${getClientIp(request)}`,
      180,
      15 * 60_000,
    )
    if (!verdict.ok) {
      throw new ApiError(
        429,
        'You are searching very quickly. Please wait a little before trying again.',
        undefined,
        { 'Retry-After': String(verdict.retryAfterSeconds) },
      )
    }

    const data = await parseBody(request, inputSchema)
    const terms = extractShopSearchTerms(data.query)
    if (terms.length === 0) return jsonOk({ recorded: false, termsRecorded: 0 })

    const day = ugandaCalendarDay()
    await db.$transaction(
      terms.map((term) => db.marketplaceSearchTermDaily.upsert({
        where: { day_term: { day, term } },
        create: {
          day,
          term,
          searches: 1,
          zeroResultSearches: data.zeroResults ? 1 : 0,
        },
        update: {
          searches: { increment: 1 },
          ...(data.zeroResults ? { zeroResultSearches: { increment: 1 } } : {}),
        },
      })),
    )

    return jsonOk({ recorded: true, termsRecorded: terms.length })
  })
}

/**
 * Seller-only, seven-day demand signals. The result counts searches rather
 * than unique people. Low-volume terms are suppressed to reduce disclosure
 * and noisy recommendations. Matched-shop counts include only public,
 * active and unexpired offers whose titles/descriptions match known aliases.
 */
export async function GET() {
  return route(async () => {
    const user = await requireUser()
    const profile = await db.businessProfile.findUnique({
      where: { userId: user.id },
      select: { userId: true },
    })
    if (!profile) throw new ApiError(403, 'Marketplace search trends are available to shop owners.')

    const since = ugandaCalendarDayOffset(MARKETPLACE_DEMAND_WINDOW_DAYS - 1)
    const aggregates = await db.marketplaceSearchTermDaily.groupBy({
      by: ['term'],
      where: { day: { gte: since } },
      _sum: { searches: true, zeroResultSearches: true },
      orderBy: [{ _sum: { searches: 'desc' } }, { term: 'asc' }],
      take: 40,
    })

    const visible = visibleMarketplaceSearchTerms(aggregates.map((row) => ({
      term: row.term,
      searches: row._sum.searches ?? 0,
      zeroResultSearches: row._sum.zeroResultSearches ?? 0,
    })))

    const now = new Date()
    const terms = await Promise.all(visible.map(async (entry) => {
      const variants = [...new Set(getSearchTermGroups(entry.term).flatMap((group) => group.terms))]
        .filter((term) => term.length >= 2 && term.length <= 32)
        .slice(0, 32)
      if (variants.length === 0) return { ...entry, matchingShops: 0, matchingShopsAtLeast: false }

      const matches = await db.listing.groupBy({
        by: ['userId'],
        where: {
          ...activePublicOfferWhere(now),
          OR: variants.flatMap((term) => [
            { title: { contains: term, mode: 'insensitive' as const } },
            { description: { contains: term, mode: 'insensitive' as const } },
          ]),
        },
        take: 101,
      })
      return {
        ...entry,
        matchingShops: Math.min(matches.length, 100),
        matchingShopsAtLeast: matches.length > 100,
      }
    }))

    return jsonOk({
      terms,
      windowDays: MARKETPLACE_DEMAND_WINDOW_DAYS,
      minimumSearches: MARKETPLACE_DEMAND_MIN_SEARCHES,
      countsAreSearchesNotPeople: true,
    })
  })
}
