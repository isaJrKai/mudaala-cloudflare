import { route, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const programmes = await db.wholesaleProgramme.findMany({
      where: {
        status: 'ACTIVE',
        wholesaler: { profile: { is: { moderationStatus: 'ACTIVE', isSeed: false } } },
        products: {
          some: {
            isActive: true,
            listing: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } },
          },
        },
      },
      include: {
        wholesaler: {
          select: {
            id: true, profile: { select: { businessName: true, photoUrl: true, county: true, area: true } },
          },
        },
        products: {
          where: { isActive: true, listing: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } },
          include: { listing: { select: { id: true, title: true, category: true, photos: true } } },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 60,
    })
    return jsonOk({
      programmes: programmes.map((programme) => ({
        id: programme.id,
        title: programme.title,
        description: programme.description,
        serviceArea: programme.serviceArea,
        openingOrderMinimum: programme.openingOrderMinimum === null ? null : Number(programme.openingOrderMinimum),
        wholesaler: {
          id: programme.wholesaler.id,
          name: programme.wholesaler.profile?.businessName?.trim() || 'Mudaala wholesaler',
          photoUrl: programme.wholesaler.profile?.photoUrl ?? null,
          county: programme.wholesaler.profile?.county ?? null,
          area: programme.wholesaler.profile?.area ?? null,
        },
        products: programme.products.slice(0, 4).map((item) => ({
          listingId: item.listing.id,
          title: item.listing.title,
          category: item.listing.category,
          photo: (() => { try { const value: unknown = JSON.parse(item.listing.photos); return Array.isArray(value) ? value.find((entry): entry is string => typeof entry === 'string') ?? null : null } catch { return null } })(),
        })),
      })),
    })
  })
}
