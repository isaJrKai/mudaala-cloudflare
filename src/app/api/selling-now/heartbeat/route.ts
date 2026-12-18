import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { getClientIp } from '@/lib/client-ip'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { SELLING_NOW_PRESENCE_TTL_MS } from '@/lib/selling-now'

export async function POST(request: Request) {
  return route(async () => {
    const seller = await requireSeller()
    const ip = getClientIp(request)
    const [ipVerdict, userVerdict] = await Promise.all([
      hit('selling-now:heartbeat:ip:' + ip, 300, 60_000),
      hit('selling-now:heartbeat:user:' + seller.id, 8, 60_000),
    ])
    if (!ipVerdict.ok || !userVerdict.ok) {
      throw new ApiError(429, 'Presence is refreshing too frequently.')
    }

    const now = new Date()
    const activeUntil = new Date(now.getTime() + SELLING_NOW_PRESENCE_TTL_MS)
    const result = await db.sellingNowOffer.updateMany({
      where: {
        sellerId: seller.id,
        status: 'LIVE',
        expiresAt: { gt: now },
      },
      data: { lastHeartbeatAt: now, activeUntil },
    })
    return jsonOk({ renewed: result.count, activeUntil: result.count ? activeUntil.toISOString() : null })
  })
}
