import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

type Params = { params: Promise<{ id: string }> }

const commentSchema = z.object({
  clientMessageId: z.string().uuid(),
  body: z.string().trim().min(1).max(500),
})

export async function GET(_request: Request, { params }: Params) {
  return route(async () => {
    const { id } = await params
    const now = new Date()
    const offer = await db.sellingNowOffer.findFirst({
      where: {
        id,
        status: 'LIVE',
        activeUntil: { gt: now },
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        sellerId: true,
        seller: {
          select: {
            isSeed: true,
            suspendedAt: true,
            profile: { select: { businessName: true, moderationStatus: true } },
          },
        },
      },
    })
    if (!offer || offer.seller.isSeed || offer.seller.suspendedAt || offer.seller.profile?.moderationStatus !== 'ACTIVE') {
      throw new ApiError(404, 'Selling Now offer not found.')
    }

    const comments = await db.sellingNowComment.findMany({
      where: { offerId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 30,
      select: {
        id: true,
        authorUserId: true,
        body: true,
        createdAt: true,
      },
    })
    return jsonOk({
      comments: comments.reverse().map((comment) => ({
        id: comment.id,
        body: comment.body,
        role: comment.authorUserId === offer.sellerId ? 'SELLER' : 'BUYER',
        authorLabel: comment.authorUserId === offer.sellerId
          ? offer.seller.profile?.businessName || 'Shop'
          : 'Buyer',
        createdAt: comment.createdAt.toISOString(),
      })),
    })
  })
}

export async function POST(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser('Sign in to join this conversation')
    const { id } = await params
    const body = await parseBody(request, commentSchema)
    const verdict = await hit('selling-now:comment:user:' + user.id, 10, 5 * 60_000)
    if (!verdict.ok) throw new ApiError(429, 'You are commenting too quickly. Please wait a moment.')

    const now = new Date()
    const offer = await db.sellingNowOffer.findFirst({
      where: {
        id,
        status: 'LIVE',
        activeUntil: { gt: now },
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        seller: { select: { isSeed: true, suspendedAt: true, profile: { select: { moderationStatus: true } } } },
      },
    })
    if (!offer || offer.seller.isSeed || offer.seller.suspendedAt || offer.seller.profile?.moderationStatus !== 'ACTIVE') {
      throw new ApiError(409, 'This offer is no longer live.')
    }

    const prior = await db.sellingNowComment.findUnique({
      where: {
        authorUserId_clientMessageId: {
          authorUserId: user.id,
          clientMessageId: body.clientMessageId,
        },
      },
      select: { id: true, offerId: true, body: true, createdAt: true },
    })
    if (prior) {
      if (prior.offerId !== id || prior.body !== body.body) {
        throw new ApiError(409, 'This comment reference was already used for different content.')
      }
      return jsonOk({ comment: { id: prior.id, body: prior.body, createdAt: prior.createdAt.toISOString() }, replayed: true })
    }

    try {
      const comment = await db.sellingNowComment.create({
        data: {
          offerId: id,
          authorUserId: user.id,
          clientMessageId: body.clientMessageId,
          body: body.body,
        },
        select: { id: true, body: true, createdAt: true },
      })
      return jsonOk({ comment: { ...comment, createdAt: comment.createdAt.toISOString() }, replayed: false }, 201)
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
      if (code === 'P2002') {
        const raced = await db.sellingNowComment.findUnique({
          where: { authorUserId_clientMessageId: { authorUserId: user.id, clientMessageId: body.clientMessageId } },
          select: { id: true, offerId: true, body: true, createdAt: true },
        })
        if (raced?.offerId === id && raced.body === body.body) {
          return jsonOk({ comment: { id: raced.id, body: raced.body, createdAt: raced.createdAt.toISOString() }, replayed: true })
        }
        throw new ApiError(409, 'This comment reference was already used for different content.')
      }
      throw error
    }
  })
}
