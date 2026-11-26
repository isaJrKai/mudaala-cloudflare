import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { supplierCatalogueItemCreateSchema } from '@/lib/wholesale-partnerships'
import { activeListingEligibilityWhere } from '@/lib/listing-visibility'
import { effectiveSupplierAvailability } from '@/lib/merchant-operations'

// Supplier products belong to a business account, not a public consumer shop.
// This endpoint only returns the signed-in supplier's own catalogue.
export async function GET() {
  return route(async () => {
    const supplier = await requireSeller()
    const items = await db.supplierCatalogueItem.findMany({
      where: { supplierId: supplier.id, isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true, title: true, description: true, category: true, photos: true,
        unit: true, availabilityStatus: true, availableQuantity: true,
        availabilityConfirmedAt: true, availabilityExpiresAt: true, isPublicPreview: true,
        createdAt: true, updatedAt: true,
      },
    })
    return jsonOk({ items: items.map((item) => ({
      ...item,
      availableQuantity: item.availableQuantity === null ? null : Number(item.availableQuantity),
      effectiveAvailabilityStatus: effectiveSupplierAvailability(item),
    })) })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const supplier = await requireSeller('Sign in to add products you supply')
    const limit = await hit('supplier-catalogue:create:' + supplier.id, 30, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have added several catalogue products. Try again later.')
    const data = await parseBody(request, supplierCatalogueItemCreateSchema)
    const item = await db.$transaction(async (tx) => {
      // Retail publication takes this same row lock before adding an OFFER
      // and reopening the shop. The shared lock prevents conflicting final state.
      await tx.$queryRaw<{ id: string }[]> `SELECT "id" FROM "BusinessProfile" WHERE "userId" = ${supplier.id} FOR UPDATE`
      const profile = await tx.businessProfile.findUnique({
        where: { userId: supplier.id },
        select: { id: true, moderationStatus: true, isSeed: true },
      })
      if (!profile || profile.moderationStatus !== 'ACTIVE' || profile.isSeed) {
        throw new ApiError(403, 'Complete an active business profile before adding products you supply.')
      }
      const created = await tx.supplierCatalogueItem.create({
        data: {
          supplierId: supplier.id,
          title: data.title,
          description: data.description,
          category: data.category,
          photos: JSON.stringify(data.photos),
          unit: data.unit?.trim() || null,
          isPublicPreview: data.isPublicPreview,
        },
        select: {
          id: true, title: true, description: true, category: true, photos: true,
          unit: true, availabilityStatus: true, availableQuantity: true, availabilityConfirmedAt: true, availabilityExpiresAt: true, isPublicPreview: true,
          createdAt: true, updatedAt: true,
        },
      })
      const now = new Date()
      const activeRetailListings = await tx.listing.count({
        where: { userId: supplier.id, type: 'OFFER', isSeed: false, ...activeListingEligibilityWhere(now) },
      })
      if (activeRetailListings === 0) {
        await tx.businessProfile.updateMany({
          where: { id: profile.id, retailStorefrontEnabled: true },
          data: { retailStorefrontEnabled: false },
        })
      }
      return created
    }, { isolationLevel: 'Serializable' })
    return jsonOk({ item: {
      ...item,
      availableQuantity: item.availableQuantity === null ? null : Number(item.availableQuantity),
      effectiveAvailabilityStatus: effectiveSupplierAvailability(item),
    } }, 201)
  })
}
