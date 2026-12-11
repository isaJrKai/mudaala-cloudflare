import { z } from 'zod'
import { ApiError, jsonOk, route } from '@/lib/api'
import { getClientIp } from '@/lib/client-ip'
import { db } from '@/lib/db'
import { extractShopSearchTerms } from '@/lib/shop-search-terms'
import { normalizeShopCode } from '@/lib/format'
import { publicShopOwnerWhere } from '@/lib/shop-visibility'
import { ugandaCalendarDay } from '@/lib/listing-analytics'
import { hit } from '@/lib/rate-limit'

const inputSchema = z.object({
  shopCode: z.string().trim().min(1).max(24),
  query: z.string().trim().min(2).max(120),
  resultCount: z.number().int().min(0).max(200),
})

/**
 * Record only bounded word-level demand aggregates for a public shop search.
 * Buyer identity and the original search phrase are deliberately discarded.
 */
export async function POST(request: Request) {
  return route(async () => {
    const verdict = await hit(
      \`shop-search-analytics:ip:\${getClientIp(request)}\`,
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

    let body: unknown
    try {
      body = await request.json()
    } catch {
      throw new ApiError(400, 'Send a valid shop search event.')
    }
    const parsed = inputSchema.safeParse(body)
    if (!parsed.success) throw new ApiError(400, 'Invalid shop search event.')

    const shopCode = normalizeShopCode(parsed.data.shopCode)
    if (!shopCode) return jsonOk({ recorded: false })

    const shop = await db.businessProfile.findUnique({
      where: { shopCode, user: { is: publicShopOwnerWhere } },
      select: { userId: true },
    })
    if (!shop) return jsonOk({ recorded: false })

    const terms = extractShopSearchTerms(parsed.data.query)
    if (terms.length === 0) return jsonOk({ recorded: false })

    const day = ugandaCalendarDay()
    const zeroResult = parsed.data.resultCount === 0
    await db.$transaction(
      terms.map((term) => db.shopSearchTermDaily.upsert({
        where: { ownerId_day_term: { ownerId: shop.userId, day, term } },
        create: {
          ownerId: shop.userId,
          day,
          term,
          searches: 1,
          zeroResultSearches: zeroResult ? 1 : 0,
        },
        update: {
          searches: { increment: 1 },
          ...(zeroResult ? { zeroResultSearches: { increment: 1 } } : {}),
        },
      })),
    )

    return jsonOk({ recorded: true, termsRecorded: terms.length })
  })
}
