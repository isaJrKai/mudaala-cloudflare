import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { createBuyerAffinitySnapshot } from '@/lib/buyer-affinity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  return route(async () => {
    const user = await requireUser()
    const saved = await db.savedProduct.findMany({
      where: { userId: user.id },
      // Return IDs only. The shortlist view fetches current public details
      // separately and can label/remove unavailable products without leaking
      // seller-private or stale listing data in this account endpoint.
      select: { listingId: true },
      orderBy: { createdAt: 'desc' },
      take: 40,
    })
    return jsonOk({ products: saved })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const body = await parseBody(request, z.object({ listingId: z.string().min(1).max(128) }))
    try {
      await db.$transaction(async (tx) => {
        const listing = await tx.listing.findFirst({
          where: { id: body.listingId, type: 'OFFER', status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } },
          select: { id: true, userId: true, category: true, taxonomyId: true, brand: true, model: true, attributes: true, price: true, currency: true, unit: true },
        })
        if (!listing) throw new ApiError(404, 'This product is no longer available to save.')

        const existing = await tx.savedProduct.findUnique({
          where: { userId_listingId: { userId: user.id, listingId: listing.id } },
          select: { id: true },
        })
        if (existing) return

        const count = await tx.savedProduct.count({ where: { userId: user.id } })
        if (count >= 40) throw new ApiError(409, 'Your account shortlist is full. Remove a saved product before adding another.')

        const savedAt = new Date()
        const affinitySnapshot = createBuyerAffinitySnapshot({
          category: listing.category,
          taxonomyId: listing.taxonomyId,
          shopOwnerId: listing.userId,
          brand: listing.brand,
          model: listing.model,
          attributes: listing.attributes,
          price: listing.price,
          currency: listing.currency,
          unit: listing.unit,
        })

        await tx.savedProduct.createMany({
          data: [{
            userId: user.id,
            listingId: listing.id,
            createdAt: savedAt,
            affinitySnapshot,
          }],
          skipDuplicates: true,
        })
      }, { isolationLevel: 'Serializable' })
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2034') {
        throw new ApiError(409, 'Your shortlist changed in another session. Refresh it and try again.')
      }
      throw error
    }
    return jsonOk({ saved: true }, 201)
  })
}

export async function DELETE(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const body = await parseBody(request, z.object({ listingId: z.string().min(1).max(128) }))
    await db.savedProduct.deleteMany({ where: { userId: user.id, listingId: body.listingId } })
    return jsonOk({ saved: false })
  })
}
