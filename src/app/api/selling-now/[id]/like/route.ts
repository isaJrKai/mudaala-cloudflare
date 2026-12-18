import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

type Params = { params: Promise<{ id: string }> }

const likeSchema = z.object({ liked: z.boolean() })

export async function PATCH(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser('Sign in to like this offer')
    const { id } = await params
    const body = await parseBody(request, likeSchema)
    const verdict = await hit('selling-now:like:user:' + user.id, 40, 5 * 60_000)
    if (!verdict.ok) throw new ApiError(429, 'You are liking offers too quickly. Please wait a moment.')

    const now = new Date()
    const offer = await db.sellingNowOffer.findFirst({
      where: { id, status: 'LIVE', activeUntil: { gt: now }, expiresAt: { gt: now } },
      select: {
        id: true,
        sellerId: true,
        seller: { select: { isSeed: true, suspendedAt: true, profile: { select: { moderationStatus: true } } } },
      },
    })
    if (!offer || offer.seller.isSeed || offer.seller.suspendedAt || offer.seller.profile?.moderationStatus !== 'ACTIVE') {
      throw new ApiError(409, 'This offer is no longer live.')
    }
    if (offer.sellerId === user.id) throw new ApiError(409, 'You cannot like your own offer.')

    if (body.liked) {
      await db.sellingNowLike.createMany({
        data: [{ offerId: id, userId: user.id }],
        skipDuplicates: true,
      })
    } else {
      await db.sellingNowLike.deleteMany({ where: { offerId: id, userId: user.id } })
    }
    const likesCount = await db.sellingNowLike.count({ where: { offerId: id } })
    return jsonOk({ liked: body.liked, likesCount })
  })
}
