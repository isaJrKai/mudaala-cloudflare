import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ApiError, jsonOk, route } from '@/lib/api'
import { COUNTIES } from '@/lib/constants'
import { getRecentlyAddedListings } from '@/lib/listings'
import { decodeRecentListingsCursor } from '@/lib/recent-listing-pagination'

const recentListingsQuerySchema = z.object({
  county: z.string().trim().max(30).optional().refine(
    (value) => !value || COUNTIES.includes(value),
    'Choose a valid Uganda district',
  ),
  limit: z.coerce.number().int().min(1).max(24).default(12),
  cursor: z.string().trim().min(1).max(1024).optional(),
})

// Public product feed. It performs no full-table count or analytics aggregation;
// each request reads at most 25 listing rows and uses stable keyset pagination.
export async function GET(request: NextRequest) {
  return route(async () => {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries())
    const parsed = recentListingsQuerySchema.safeParse(raw)
    if (!parsed.success) throw new ApiError(400, 'Invalid recently added filters')

    const cursor = parsed.data.cursor
      ? decodeRecentListingsCursor(parsed.data.cursor)
      : null
    if (parsed.data.cursor && !cursor) {
      throw new ApiError(400, 'Invalid recently added page cursor')
    }

    const result = await getRecentlyAddedListings({
      county: parsed.data.county,
      limit: parsed.data.limit,
      cursor,
    })
    const response = jsonOk(result)
    response.headers.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
    return response
  })
}
