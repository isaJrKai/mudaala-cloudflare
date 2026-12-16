import { route, jsonOk, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { publicListingOwnerWhere } from '@/lib/shop-visibility'
import { recordListingImpression } from '@/lib/listing-analytics'

const MAX_LISTINGS_PER_BEACON = 24
const MAX_BEACONS_PER_IP_PER_HOUR = 180
const WINDOW_MS = 60 * 60 * 1000

/**
 * A feed beacon records only confirmed visibility: the browser sends a listing
 * after at least half its card has remained visible for one second. The server
 * rechecks public listing eligibility and excludes the seller and moderators.
 * Rows are aggregated by listing and Kampala day; raw viewer identifiers are
 * never persisted.
 */
export async function POST(request: Request) {
  return route(async () => {
    const body = await request.json().catch(() => null) as { listingIds?: unknown } | null
    if (!body || !Array.isArray(body.listingIds) || body.listingIds.length > MAX_LISTINGS_PER_BEACON) {
      throw new ApiError(400, 'Send a valid, bounded listing impression batch')
    }

    const listingIds = [...new Set(body.listingIds.filter(
      (id): id is string => typeof id === 'string' && id.length >= 8 && id.length <= 32,
    ))]
    if (listingIds.length === 0) return jsonOk({ recorded: 0 })

    const viewer = await getSessionUser()
    if (viewer && isAdminUser(viewer)) return jsonOk({ recorded: 0 })

    const verdict = await hit(
      'public-impression:ip:' + getClientIp(request),
      MAX_BEACONS_PER_IP_PER_HOUR,
      WINDOW_MS,
    )
    if (!verdict.ok) {
      throw new ApiError(429, 'Feed activity is arriving too quickly. Please try again later.')
    }

    const listings = await db.listing.findMany({
      where: {
        AND: [
          activePublicOfferWhere(new Date()),
          { id: { in: listingIds } },
          { user: { is: publicListingOwnerWhere } },
        ],
      },
      select: { id: true, userId: true, title: true },
    })

    const eligible = viewer ? listings.filter((listing) => listing.userId !== viewer.id) : listings
    await Promise.all(eligible.map((listing) => recordListingImpression({
      listingId: listing.id,
      ownerId: listing.userId,
      listingTitle: listing.title,
    })))

    return jsonOk({ recorded: eligible.length })
  })
}
