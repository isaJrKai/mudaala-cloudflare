import { route, jsonOk, ApiError } from '@/lib/api'
import { db } from '@/lib/db'

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: Context) {
  return route(async () => {
    const { id } = await context.params
    const programme = await db.wholesaleProgramme.findFirst({
      where: {
        id, status: 'ACTIVE',
        wholesaler: { profile: { is: { moderationStatus: 'ACTIVE', isSeed: false } } },
      },
      include: {
        wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true, county: true, area: true, description: true, phone: true, whatsapp: true } } } },
        criteria: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
        products: {
          where: { isActive: true, listing: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } },
          include: { listing: { select: { id: true, title: true, description: true, category: true, price: true, unit: true, photos: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!programme) throw new ApiError(404, 'This retailer programme is not available.')
    if (!programme.products.length) throw new ApiError(404, 'This retailer programme is not accepting applications right now.')
    return jsonOk({
      programme: {
        id: programme.id, title: programme.title, description: programme.description,
        serviceArea: programme.serviceArea,
        openingOrderMinimum: programme.openingOrderMinimum === null ? null : Number(programme.openingOrderMinimum),
        reorderOrderMinimum: programme.reorderOrderMinimum === null ? null : Number(programme.reorderOrderMinimum),
        currency: programme.currency,
        wholesaler: {
          id: programme.wholesaler.id,
          name: programme.wholesaler.profile?.businessName?.trim() || programme.wholesaler.name,
          photoUrl: programme.wholesaler.profile?.photoUrl ?? null,
          county: programme.wholesaler.profile?.county ?? null,
          area: programme.wholesaler.profile?.area ?? null,
          description: programme.wholesaler.profile?.description ?? null,
          phone: programme.wholesaler.profile?.phone ?? null,
          whatsapp: programme.wholesaler.profile?.whatsapp ?? null,
        },
        criteria: programme.criteria.map(({ id, title, description, importance, timing, evidenceType, sortOrder }) => ({ id, title, description, importance, timing, evidenceType, sortOrder })),
        // Public visitors see the catalogue, never the negotiated wholesale prices.
        products: programme.products.map((item) => ({
          listingId: item.listing.id, title: item.listing.title,
          description: item.listing.description, category: item.listing.category,
          listedPrice: item.listing.price,
          unit: item.listing.unit,
          photos: (() => { try { return JSON.parse(item.listing.photos) } catch { return [] } })(),
        })),
      },
    })
  })
}
