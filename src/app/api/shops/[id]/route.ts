import { NextRequest } from 'next/server'
import { route, jsonOk, ApiError } from '@/lib/api'
import { getShopPage } from '@/lib/shop'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { recordShopDailyEvent } from '@/lib/listing-analytics'

type Params = { params: Promise<{ id: string }> }

// Public shop page - the seller's own space: identity, trust checklist and
// their paginated ACTIVE catalogue. No sign-in for buyers, ever.
export async function GET(request: NextRequest, { params }: Params) {
  return route(async () => {
    const { id } = await params
    const rawPage = request.nextUrl.searchParams.get('page')
    const page = rawPage === null ? 1 : Number(rawPage)
    if (!Number.isSafeInteger(page) || page < 1 || page > 10_000 || (rawPage !== null && !/^[1-9]\d*$/.test(rawPage))) {
      throw new ApiError(400, 'Page must be a positive whole number.')
    }
    const rawSearchQuery = request.nextUrl.searchParams.get('q') ?? ''
    if (rawSearchQuery.length > 120) throw new ApiError(400, 'Search is limited to 120 characters.')
    const data = await getShopPage(id, page, rawSearchQuery)
    if (!data) throw new ApiError(404, 'This shop does not exist')

    const viewer = await getSessionUser()
    if (page === 1 && (!viewer || (viewer.id !== id && !isAdminUser(viewer)))) {
      // Daily aggregates contain no viewer identity. A telemetry failure must
      // not prevent buyers from opening the public shop.
      await recordShopDailyEvent({ ownerId: id, event: 'SHOP_VIEW' }).catch(() => undefined)
    }
    return jsonOk(data)
  })
}
