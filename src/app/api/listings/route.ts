import { NextRequest } from 'next/server'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { getSessionUser } from '@/lib/auth'
import { isBuyerPersonalisationEnabled } from '@/lib/env-flags'
import { getClientIp } from '@/lib/client-ip'
import { listingCreateSchema, listingQuerySchema } from '@/lib/validation'
import { searchListings, serializeListing } from '@/lib/listings'
import { publishListingForSeller } from '@/lib/listing-publisher'
import { hit, PUBLIC_CATALOGUE_WINDOW_MS, PUBLIC_LISTING_SEARCH_MAX } from '@/lib/rate-limit'

// Public search - filter, sort and paginate in the database, not the browser.
export async function GET(request: NextRequest) {
  return route(async () => {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries())
    const cleaned = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== '' && v !== 'any'),
    )
    // Numeric coercion for query params arriving as strings.
    const coerced: Record<string, unknown> = { ...cleaned }
    for (const key of ['minPrice', 'maxPrice', 'page', 'pageSize', 'lat', 'lng']) {
      if (typeof coerced[key] === 'string' && (coerced[key] as string) !== '') {
        coerced[key] = Number(coerced[key])
      }
    }
    const query = listingQuerySchema.safeParse(coerced)
    if (!query.success) {
      throw new ApiError(400, 'Invalid search filters')
    }
    // Public discovery remains guest-friendly, but a single trusted client IP
    // cannot rapidly walk every page of the seller catalogue network.
    const ip = getClientIp(request)
    const verdict = await hit(`catalogue:search:ip:${ip}`, PUBLIC_LISTING_SEARCH_MAX, PUBLIC_CATALOGUE_WINDOW_MS)
    if (!verdict.ok) {
      throw new ApiError(429, 'You are browsing very quickly. Please wait a little before searching again.', undefined, { 'Retry-After': String(verdict.retryAfterSeconds) })
    }

    // Only resolve a session when both experimental ranking and buyer
    // affinity are explicitly enabled. Public/guest Browse remains unchanged.
    let buyerId: string | undefined
    const unfilteredDiscovery = !query.data.q?.trim()
      && !query.data.category
      && (query.data.sort === undefined || query.data.sort === 'discovery')
    if (unfilteredDiscovery && isBuyerPersonalisationEnabled()) {
      try {
        buyerId = (await getSessionUser())?.id
      } catch {
        // Authentication lookup must not turn public discovery into a hard dependency.
        buyerId = undefined
      }
    }

    const result = await searchListings({ query: query.data, buyerId })
    return jsonOk(result)
  })
}

// Publish a listing. Ownership and every field are validated server-side.
export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in to publish a listing')

    const data = await parseBody(request, listingCreateSchema)
    const listing = await publishListingForSeller({
      seller: user,
      data,
      ipKey: getClientIp(request),
    })

    return jsonOk({ listing: serializeListing(listing) }, 201)
  })
}
