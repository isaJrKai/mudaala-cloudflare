import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { SELLING_NOW_PRESENCE_TTL_MS, SELLING_NOW_REPOST_COOLDOWN_MS } from '@/lib/selling-now'

type Params = { params: Promise<{ id: string }> }

export async function POST(_request: Request, { params }: Params) {
  return route(async () => {
    const seller = await requireSeller()
    const { id } = await params
    const now = new Date()
    const offer = await db.sellingNowOffer.findFirst({
      where: {
        id,
        sellerId: seller.id,
        status: { in: ['LIVE', 'PAUSED'] },
        expiresAt: { gt: now },
      },
      select: { id: true, lastPushedAt: true, expiresAt: true },
    })
    if (!offer) throw new ApiError(409, 'This offer has ended. Start a new offer if the item is still available.')

    const nextPushAt = offer.lastPushedAt.getTime() + SELLING_NOW_REPOST_COOLDOWN_MS
    if (nextPushAt > now.getTime()) {
      const retryAfter = Math.ceil((nextPushAt - now.getTime()) / 1000)
      throw new ApiError(429, 'This offer was pushed recently. You can repost it in ' + retryAfter + ' seconds.', undefined, { 'Retry-After': String(retryAfter) })
    }

    const activeUntil = new Date(now.getTime() + SELLING_NOW_PRESENCE_TTL_MS)
    const updated = await db.sellingNowOffer.updateMany({
      where: {
        id: offer.id,
        sellerId: seller.id,
        status: { in: ['LIVE', 'PAUSED'] },
        lastPushedAt: offer.lastPushedAt,
        expiresAt: { gt: now },
      },
      data: {
        status: 'LIVE',
        lastPushedAt: now,
        lastHeartbeatAt: now,
        activeUntil,
        repostCount: { increment: 1 },
      },
    })
    if (!updated.count) throw new ApiError(409, 'This offer changed while you were reposting. Refresh and try again.')
    return jsonOk({ ok: true, activeUntil: activeUntil.toISOString() })
  })
}
