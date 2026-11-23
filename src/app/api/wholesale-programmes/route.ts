import { route, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'
import { effectiveSupplierAvailability } from '@/lib/merchant-operations'

const publicProductWhere = {
  isActive: true,
  OR: [
    { listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } },
    { supplierCatalogueItem: { is: { isActive: true, isPublicPreview: true } } },
  ],
}

const hasSupplyProductsWhere = {
  isActive: true,
  OR: [
    { listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } },
    { supplierCatalogueItem: { is: { isActive: true } } },
  ],
}

function firstPhoto(raw: string | null | undefined) {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(value) ? value.find((entry): entry is string => typeof entry === 'string') ?? null : null
  } catch {
    return null
  }
}

export async function GET() {
  return route(async () => {
    const programmes = await db.wholesaleProgramme.findMany({
      where: {
        status: 'ACTIVE',
        wholesaler: { profile: { is: { moderationStatus: 'ACTIVE', isSeed: false } } },
        products: { some: hasSupplyProductsWhere },
      },
      include: {
        wholesaler: {
          select: {
            id: true,
            profile: { select: { businessName: true, photoUrl: true, county: true, area: true } },
          },
        },
        products: {
          where: publicProductWhere,
          include: {
            listing: { select: { id: true, title: true, category: true, photos: true } },
            supplierCatalogueItem: { select: { id: true, title: true, category: true, photos: true, isPublicPreview: true, availabilityStatus: true, availabilityConfirmedAt: true, availabilityExpiresAt: true } },
          },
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
        supplier: {
          id: programme.wholesaler.id,
          name: programme.wholesaler.profile?.businessName?.trim() || 'Mudaala supplier',
          photoUrl: programme.wholesaler.profile?.photoUrl ?? null,
          county: programme.wholesaler.profile?.county ?? null,
          area: programme.wholesaler.profile?.area ?? null,
        },
        products: programme.products.slice(0, 4).map((item) => {
          const product = item.listing ?? item.supplierCatalogueItem
          return {
            listingId: item.listingId ?? item.supplierCatalogueItemId,
            title: product?.title ?? '',
            category: product?.category ?? '',
            photo: firstPhoto(product?.photos),
            availabilityStatus: item.supplierCatalogueItem ? effectiveSupplierAvailability(item.supplierCatalogueItem) : null,
          }
        }).filter((item) => Boolean(item.listingId)),
      })),
    })
  })
}
