import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { supplierCatalogueItemCreateSchema } from '@/lib/wholesale-partnerships'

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
        unit: true, availabilityStatus: true, isPublicPreview: true,
        createdAt: true, updatedAt: true,
      },
    })
    return jsonOk({ items })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const supplier = await requireSeller('Sign in to add products you supply')
    const limit = await hit('supplier-catalogue:create:' + supplier.id, 30, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have added several catalogue products. Try again later.')
    const data = await parseBody(request, supplierCatalogueItemCreateSchema)
    const profile = await db.businessProfile.findUnique({
      where: { userId: supplier.id },
      select: { id: true, moderationStatus: true, isSeed: true },
    })
    if (!profile || profile.moderationStatus !== 'ACTIVE' || profile.isSeed) {
      throw new ApiError(403, 'Complete an active business profile before adding products you supply.')
    }
    const item = await db.supplierCatalogueItem.create({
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
        unit: true, availabilityStatus: true, isPublicPreview: true,
        createdAt: true, updatedAt: true,
      },
    })
    // A supplier-only business should not briefly appear as an empty retail shop
    // while preparing its catalogue. Publishing a consumer offer reopens it.
    const activeRetailListings = await db.listing.count({
      where: {
        userId: supplier.id,
        type: 'OFFER',
        status: 'ACTIVE',
        isSeed: false,
        expiresAt: { gt: new Date() },
      },
    })
    if (activeRetailListings === 0) {
      await db.businessProfile.updateMany({
        where: { id: profile.id, retailStorefrontEnabled: true },
        data: { retailStorefrontEnabled: false },
      })
    }
    return jsonOk({ item }, 201)
  })
}
