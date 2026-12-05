import { ApiError, jsonOk, requireSeller, route as apiRoute } from '@/lib/api'
import { db } from '@/lib/db'
import { publicShopOwnerWhere } from '@/lib/shop-visibility'

type Params = { params: Promise<{ slug: string }> }

function readArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch { return [] }
}

export async function GET(request: Request, { params }: Params) {
  return apiRoute(async () => {
    const { slug } = await params
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
      throw new ApiError(404, 'Showroom not found')
    }
    const now = new Date()
    const preview = new URL(request.url).searchParams.get('preview') === '1'
    const previewUser = preview ? await requireSeller('Sign in as the shop owner to preview this showroom') : null
    const showroom = await db.shopShowroom.findFirst({
      where: preview ? { slug, userId: previewUser!.id } : { slug, status: 'PUBLISHED', publishedAt: { lte: now }, user: { is: publicShopOwnerWhere } },
      include: {
        user: {
          select: {
            id: true,
            profile: {
              select: {
                businessName: true, moderationStatus: true, photoUrl: true, coverPhotoUrl: true, category: true,
                phone: true, whatsapp: true,
                description: true, county: true, area: true,
                hours: true, shopCode: true, websiteUrl: true,
              },
            },
          },
        },
      },
    })
    if (!showroom || !showroom.user.profile || (!preview && showroom.user.profile.moderationStatus !== 'ACTIVE')) throw new ApiError(404, 'Showroom not found')

    const listingIds = readArray(showroom.listingIds).slice(0, 60)
    const listings = listingIds.length ? await db.listing.findMany({
      where: {
        id: { in: listingIds },
        userId: showroom.userId,
        type: 'OFFER',
        status: 'ACTIVE',
        isSeed: false,
        expiresAt: { gt: now },
      },
      select: {
        id: true, title: true, description: true, category: true, brand: true, model: true, imageRoles: true,
        price: true, compareAtPrice: true, currency: true, priceNegotiable: true,
        availabilityStatus: true, photos: true, publishedAt: true, unit: true,
        typedAttributes: {
          orderBy: { displayOrder: 'asc' },
          select: { key: true, label: true, valueType: true, textValue: true, numericValue: true, booleanValue: true, unit: true, displayOrder: true },
        },
        priceTiers: {
          orderBy: { sortOrder: 'asc' },
          select: { minQuantity: true, maxQuantity: true, unitPrice: true, currency: true, sortOrder: true },
        },
        variants: {
          orderBy: { sortOrder: 'asc' },
          select: { label: true, options: true, stockQuantity: true, trackInventory: true, availabilityStatus: true },
        },
      },
    }) : []

    const categoryGrammars = await db.showroomCategoryGrammar.findMany({
      where: { userId: showroom.userId },
      orderBy: { categoryKey: 'asc' },
      select: { categoryKey: true, grammarId: true, source: true, confirmedAt: true },
    })

    const byId = new Map(listings.map((listing) => [listing.id, listing]))
    const orderedListings = listingIds.flatMap((id) => {
      const listing = byId.get(id)
      if (!listing) return []
      return [{
        ...listing,
        photos: readArray(listing.photos).slice(0, 4),
        imageRoles: listing.imageRoles && typeof listing.imageRoles === 'object' && !Array.isArray(listing.imageRoles) ? listing.imageRoles : {},
        typedAttributes: listing.typedAttributes.map((attribute) => ({
          ...attribute,
          numericValue: attribute.numericValue === null ? null : Number(attribute.numericValue),
        })),
        priceTiers: listing.priceTiers.map((tier) => ({
          minQuantity: Number(tier.minQuantity),
          maxQuantity: tier.maxQuantity === null ? null : Number(tier.maxQuantity),
          unitPrice: Number(tier.unitPrice),
          currency: tier.currency,
        })),
        publishedAt: listing.publishedAt.toISOString(),
      }]
    })
    const profile = showroom.user.profile
    let photos: string[] = []
    let sections: unknown[] = []
    try { photos = readArray(showroom.photos) } catch { /* empty gallery */ }
    try {
      const parsed: unknown = JSON.parse(showroom.content)
      if (Array.isArray(parsed)) sections = parsed
    } catch { /* empty sections */ }

    const response = jsonOk({
      showroom: {
        id: showroom.id, slug: showroom.slug, templateId: showroom.templateId,
        templateVersion: showroom.templateVersion, title: showroom.title,
        headline: showroom.headline, introduction: showroom.introduction, story: showroom.story,
        logoUrl: showroom.logoUrl, primaryColor: showroom.primaryColor, accentColor: showroom.accentColor,
        coverPhotoUrl: showroom.coverPhotoUrl, photos, sections,
        publishedAt: showroom.publishedAt?.toISOString() ?? null,
      },
      shop: {
        id: showroom.user.id,
        name: profile.businessName,
        logoUrl: profile.photoUrl,
        coverPhotoUrl: profile.coverPhotoUrl,
        category: profile.category,
        description: profile.description,
        area: profile.area,
        county: profile.county,
        hours: profile.hours,
        shopCode: profile.shopCode,
        websiteUrl: profile.websiteUrl,
        phone: profile.phone,
        whatsapp: profile.whatsapp,
      },
      products: orderedListings,
      categoryGrammars: categoryGrammars.map((binding) => ({
        ...binding,
        confirmedAt: binding.confirmedAt?.toISOString() ?? null,
      })),
    })
    if (preview) response.headers.set('Cache-Control', 'private, no-store')
    return response
  })
}
