import { jsonOk, route } from '@/lib/api'
import { getDailyDropListings } from '@/lib/listings'

// The selection is public, identical for guests and signed-in buyers, and
// contains no buyer/session-specific cache key.
export async function GET() {
  return route(async () => {
    const result = await getDailyDropListings()
    const response = jsonOk(result)
    response.headers.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
    return response
  })
}
