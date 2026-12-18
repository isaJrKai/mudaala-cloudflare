import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'

function parsePhotos(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 1)
      : []
  } catch {
    return []
  }
}

export async function GET() {
  return route(async () => {
    const seller = await requireSeller()
    const profile = await db.businessProfile.findUnique({
      where: { userId: seller.id },
      select: { moderationStatus: true },
    })
    if (!profile || profile.moderationStatus !== 'ACTIVE') throw new ApiError(403, 'An active shop is required.')

    const offers = await db.sellingNowOffer.findMany({
      where: { sellerId: seller.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 30,
      select: {
        id: true,
        details: true,
        status: true,
        lastPushedAt: true,
        activeUntil: true,
        expiresAt: true,
        repostCount: true,
        listing: { select: { title: true, price: true, currency: true, photos: true } },
        _count: { select: { likes: true, comments: true } },
      },
    })

    return jsonOk({
      offers: offers.map((offer) => ({
        id: offer.id,
        title: offer.listing.title,
        price: offer.listing.price,
        currency: offer.listing.currency,
        photos: parsePhotos(offer.listing.photos),
        details: offer.details,
        status: offer.status,
        activeUntil: offer.activeUntil.toISOString(),
        lastPushedAt: offer.lastPushedAt.toISOString(),
        expiresAt: offer.expiresAt.toISOString(),
        repostCount: offer.repostCount,
        likesCount: offer._count.likes,
        commentsCount: offer._count.comments,
      })),
    })
  })
}
