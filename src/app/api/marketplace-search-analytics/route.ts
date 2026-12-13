import { z } from 'zod'
import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { getClientIp } from '@/lib/client-ip'
import { db } from '@/lib/db'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { getListingSearchWhereGroups } from '@/lib/listings'
import { extractShopSearchTerms } from '@/lib/shop-search-terms'
import { parseSearchIntent } from '@/lib/search'
import { ugandaCalendarDay } from '@/lib/listing-analytics'
import { hit } from '@/lib/rate-limit'

const inputSchema = z.object({
  query: z.string().trim().min(2).max(120),
})

/**
 * Record marketplace search events as daily word aggregates. Raw phrases,
 * buyer/session identifiers and IP addresses are never stored.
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
    const searchText = parseSearchIntent(data.query).text
    const terms = extractShopSearchTerms(searchText)
    if (terms.length === 0) return jsonOk({ recorded: false })

    // Evaluate each bounded word independently so a multi-product query such
    // as "phone charger" does not mark both words as unmet when one is stocked.
    const matchingOffers = await Promise.all(terms.map((term) => db.listing.count({
      where: {
        ...activePublicOfferWhere(),
        AND: getListingSearchWhereGroups(term, false),
      },
    })))

    const day = ugandaCalendarDay()
    await db.$transaction(terms.map((term, index) => db.marketplaceSearchTermDaily.upsert({
      where: { day_term: { day, term } },
      create: {
        day,
        term,
        searches: 1,
        zeroResultSearches: matchingOffers[index] === 0 ? 1 : 0,
      },
      update: {
        searches: { increment: 1 },
        ...(matchingOffers[index] === 0 ? { zeroResultSearches: { increment: 1 } } : {}),
      },
    })))

    return jsonOk({ recorded: true, termsRecorded: terms.length })
  })
}
