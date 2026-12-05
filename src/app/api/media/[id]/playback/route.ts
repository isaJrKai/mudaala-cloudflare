import { ApiError, jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'
import { canUseMediaFeatures, mediaPublishingEnabled, mediaTestingModeEnabled } from '@/lib/merchant-media'
import { requireUser } from '@/lib/api'
import { isAdminIdentity } from '@/lib/admin'

interface RouteContext { params: Promise<{ id: string }> }
interface TokenResponse { success?: boolean; result?: { token?: string } }

export async function GET(request: Request, context: RouteContext) {
  return route(async () => {
  if (mediaTestingModeEnabled()) {
    const user = await requireUser()
    if (!canUseMediaFeatures(user.id, isAdminIdentity(user))) throw new ApiError(404, 'This video is not available')
  } else if (!mediaPublishingEnabled()) throw new ApiError(404, 'This video is not available')
  const { id } = await context.params
  const url = new URL(request.url)
  const shopId = url.searchParams.get('shopId')
  const media = await db.merchantMedia.findFirst({
    where: {
      id,
      status: 'PUBLISHED',
      moderationStatus: 'APPROVED',
      OR: [
        { visibility: 'DISCOVERY', discoveryEligible: true },
        ...(shopId ? [{ visibility: 'SHOP_ONLY', ownerId: shopId }] : []),
      ],
    },
    select: { id: true, provider: true, providerAssetId: true },
  })
  if (!media || media.provider !== 'CLOUDFLARE_STREAM' || !media.providerAssetId) {
    return jsonOk({ error: 'This video is not available' }, 404)
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
  const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
  const customerCode = process.env.CLOUDFLARE_STREAM_CUSTOMER_CODE?.trim()
  if (!accountId || !apiToken || !customerCode || !/^[a-z0-9-]{3,80}$/i.test(customerCode)) {
    return jsonOk({ error: 'Video playback is not configured yet' }, 503)
  }
  const response = await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(media.providerAssetId) + '/token',
    {
      method: 'POST',
      headers: { authorization: 'Bearer ' + apiToken, 'content-type': 'application/json' },
      body: JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 300 }),
      signal: AbortSignal.timeout(8_000),
    },
  ).catch(() => null)
  if (!response?.ok) return jsonOk({ error: 'Video playback is temporarily unavailable' }, 502)
  const payload = await response.json().catch(() => null) as TokenResponse | null
  const token = payload?.success ? payload.result?.token : null
  if (!token || !/^[A-Za-z0-9._-]+$/.test(token)) return jsonOk({ error: 'Video playback is temporarily unavailable' }, 502)
  return jsonOk({
    iframeUrl: 'https://customer-' + customerCode + '.cloudflarestream.com/' + token + '/iframe',
    expiresInSeconds: 300,
  })
  })
}
