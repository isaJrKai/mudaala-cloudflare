import { jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { recommendNextMerchantAction } from '@/lib/merchant-growth'
import { activeListingEligibilityWhere } from '@/lib/listing-visibility'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { categoryLabel } from '@/lib/constants'
import { placeOf } from '@/lib/ad-page'
import { findTaxonomyNode } from '@/lib/product-taxonomy'
import { shopProductSearchableText, shopSearchAttributes } from '@/lib/shop-search-terms'

function photoCount(raw: string): number {
  try {
    const photos: unknown = JSON.parse(raw)
    return Array.isArray(photos) ? photos.filter((photo) => typeof photo === 'string' && photo.length > 0).length : 0
  } catch {
    return 0
  }
}

/**
 * Return the current merchant's next best action, derived only from their
 * authenticated server-side shop records and explicit merchant events.
 */
export async function GET() {
  return route(async () => {
    const user = await requireSeller('Sign in to see your shop recommendations')
    const now = new Date()
    const [profile, listings, supplierCatalogueCount, programme, posterGenerated, posterShared, posterShareInitiated, latestPhotoAdded, searchDemandRows] = await Promise.all([
      db.businessProfile.findUnique({
        where: { userId: user.id },
        select: {
          photoUrl: true, description: true, area: true, hours: true, whatsapp: true,
          shopCode: true, retailStorefrontEnabled: true,
        },
      }),
      db.listing.findMany({
        where: { userId: user.id, type: 'OFFER', ...activeListingEligibilityWhere(now) },
        select: {
          id: true, title: true, photos: true,
          area: true, county: true, category: true, taxonomyId: true,
          brand: true, model: true, attributes: true,
        },
        orderBy: { publishedAt: 'desc' },
        take: 100,
      }),
      db.supplierCatalogueItem.count({ where: { supplierId: user.id, isActive: true } }),
      db.wholesaleProgramme.findUnique({ where: { wholesalerId: user.id }, select: { status: true } }),
      db.merchantGrowthEvent.findFirst({ where: { userId: user.id, eventType: 'POSTER_GENERATED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { createdAt: true } }),
      db.merchantGrowthEvent.findFirst({ where: { userId: user.id, eventType: 'POSTER_SHARED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { createdAt: true } }),
      db.merchantGrowthEvent.findFirst({ where: { userId: user.id, eventType: 'POSTER_SHARE_INITIATED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { createdAt: true } }),
      db.merchantGrowthEvent.findFirst({ where: { userId: user.id, eventType: 'PRODUCT_PHOTO_ADDED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { entityId: true, createdAt: true } }),
      db.shopSearchTermDaily.groupBy({
        by: ['term'],
        where: { ownerId: user.id, day: { gte: ugandaCalendarDayOffset(29) } },
        _sum: { searches: true, zeroResultSearches: true },
        orderBy: [{ _sum: { zeroResultSearches: 'desc' } }, { _sum: { searches: 'desc' } }, { term: 'asc' }],
        take: 40,
      }),
    ])
    const photoShareEvent = latestPhotoAdded?.entityId
      ? await db.merchantGrowthEvent.findFirst({
          where: { userId: user.id, eventType: 'PRODUCT_PHOTOS_SHARE_INITIATED', entityId: latestPhotoAdded.entityId, createdAt: { gte: latestPhotoAdded.createdAt } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { createdAt: true },
        })
      : null

    const recommendation = recommendNextMerchantAction({
      shopExists: Boolean(profile),
      shopId: user.id,
      profile,
      retailStorefrontEnabled: profile?.retailStorefrontEnabled ?? true,
      supplierCatalogueCount,
      hasActiveWholesaleProgramme: programme?.status === 'ACTIVE',
      activeProducts: listings.map((listing) => {
        const node = listing.taxonomyId ? findTaxonomyNode(listing.taxonomyId) : undefined
        return {
          id: listing.id,
          title: listing.title,
          photoCount: photoCount(listing.photos),
          searchableText: shopProductSearchableText({
            title: listing.title,
            place: placeOf(listing),
            group: node?.label ?? categoryLabel(listing.category),
            brand: listing.brand,
            model: listing.model,
            attributes: shopSearchAttributes(listing.attributes),
          }),
        }
      }),
      posterGeneratedAt: posterGenerated?.createdAt ?? null,
      posterSharedAt: posterShared?.createdAt ?? null,
      posterShareInitiatedAt: posterShareInitiated?.createdAt ?? null,
      latestPhotoAddedAt: latestPhotoAdded?.createdAt ?? null,
      latestPhotoListingId: latestPhotoAdded?.entityId ?? null,
      latestPhotoListingTitle: (() => { const item = listings.find((listing) => listing.id === latestPhotoAdded?.entityId); return item && photoCount(item.photos) > 0 ? item.title : null })(),
      productPhotosShareInitiatedAt: photoShareEvent?.createdAt ?? null,
      unmetSearchTerms: searchDemandRows
        .filter((row) => (row._sum.searches ?? 0) >= 2 && (row._sum.zeroResultSearches ?? 0) >= 2)
        .map((row) => ({
          term: row.term,
          searches: row._sum.searches ?? 0,
          zeroResultSearches: row._sum.zeroResultSearches ?? 0,
        })),
    })

    return jsonOk({ shopExists: Boolean(profile), recommendation })
  })
}
