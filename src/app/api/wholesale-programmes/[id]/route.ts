import { route, jsonOk, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { effectiveSupplierAvailability } from '@/lib/merchant-operations'

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: Context) {
  return route(async () => {
    const { id } = await context.params
    const programme = await db.wholesaleProgramme.findFirst({
      where: {
        id, status: 'ACTIVE',
        wholesaler: { profile: { is: { moderationStatus: 'ACTIVE', isSeed: false } } },
        products: {
          some: {
            isActive: true,
            OR: [
              { listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } },
              { supplierCatalogueItem: { is: { isActive: true } } },
            ],
          },
        },
      },
      include: {
        wholesaler: {
          select: {
            id: true, name: true,
            profile: { select: { businessName: true, photoUrl: true, county: true, area: true, description: true, phone: true, whatsapp: true } },
          },
        },
        criteria: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
        products: {
          where: {
            isActive: true,
            OR: [
              { listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } },
              { supplierCatalogueItem: { is: { isActive: true, isPublicPreview: true } } },
            ],
          },
          include: {
            listing: { select: { id: true, title: true, description: true, category: true, price: true, unit: true, photos: true } },
            supplierCatalogueItem: { select: { id: true, title: true, description: true, category: true, unit: true, photos: true, availabilityStatus: true, availabilityConfirmedAt: true, availabilityExpiresAt: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!programme) throw new ApiError(404, 'This supplier is not available.')
    return jsonOk({
      programme: {
        id: programme.id,
        title: programme.title,
        description: programme.description,
        serviceArea: programme.serviceArea,
        openingOrderMinimum: programme.openingOrderMinimum === null ? null : Number(programme.openingOrderMinimum),
        reorderOrderMinimum: programme.reorderOrderMinimum === null ? null : Number(programme.reorderOrderMinimum),
        currency: programme.currency,
        supplier: {
          id: programme.wholesaler.id,
          name: programme.wholesaler.profile?.businessName?.trim() || programme.wholesaler.name,
          photoUrl: programme.wholesaler.profile?.photoUrl ?? null,
          county: programme.wholesaler.profile?.county ?? null,
          area: programme.wholesaler.profile?.area ?? null,
        },
        criteria: programme.criteria.map(({ id, title, description, importance, timing, evidenceType, sortOrder }) => ({ id, title, description, importance, timing, evidenceType, sortOrder })),
        // Public visitors see product teasers only. Every price and negotiated term remains private.
        products: programme.products.map((item) => {
          const source = item.listing ?? item.supplierCatalogueItem
          const productId = item.listingId ?? item.supplierCatalogueItemId
          return {
            listingId: productId,
            title: source?.title ?? '',
            description: source?.description ?? '',
            category: source?.category ?? '',
            listedPrice: item.listing?.price ?? null,
            unit: item.unit ?? source?.unit ?? null,
            photos: (() => { try { return JSON.parse(source?.photos ?? '[]') } catch { return [] } })(),
            availabilityStatus: item.supplierCatalogueItem ? effectiveSupplierAvailability(item.supplierCatalogueItem) : null,
          }
        }).filter((item) => Boolean(item.listingId)),
        hasPrivateProducts: programme.products.length === 0,
      },
    })
  })
}
