import { NextRequest } from 'next/server'
import { route, jsonOk, requireSeller, ApiError } from '@/lib/api'
import { listingUpdateSchema, listingStatusSchema, isTransitionAllowed, fieldErrors, listingNeedsUnit, normalizePhone, type CountryKey } from '@/lib/validation'
import { db } from '@/lib/db'
import { expireOverdueListings, getOwnedListingOr404, sanitizePhotos, sanitizePhotoMetadata, serializeListing } from '@/lib/listings'
import { LISTING_ACTIVE_DAYS, countryDef, findProhibitedItem } from '@/lib/constants'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser, requireAdmin } from '@/lib/admin'
import { findTaxonomyNode, isValidTaxonomyAttributes, taxonomyAncestors } from '@/lib/product-taxonomy'
import { recordListingDailyEvent } from '@/lib/listing-analytics'
import { hit, PUBLIC_CATALOGUE_WINDOW_MS, PUBLIC_LISTING_DETAIL_MAX } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'
import { effectiveVariantAvailabilityStatus } from '@/lib/catalogue-inventory'
type Params = { params: Promise<{ id: string }> }

// Public detail view. Also expires overdue listings so status is always truthful.
export async function GET(request: NextRequest, { params }: Params) {
  return route(async () => {
    // Opening product pages is unrestricted for buyers, but a scraper cannot
    // sweep the entire catalogue at machine speed from one trusted IP.
    const ip = getClientIp(request)
    const verdict = await hit(`catalogue:detail:ip:${ip}`, PUBLIC_LISTING_DETAIL_MAX, PUBLIC_CATALOGUE_WINDOW_MS)
    if (!verdict.ok) {
      throw new ApiError(429, 'You are opening products very quickly. Please wait a little before trying again.', undefined, { 'Retry-After': String(verdict.retryAfterSeconds) })
    }

    const { id } = await params
    await expireOverdueListings()

    const listing = await db.listing.findUnique({
      where: { id },
      include: {
        variants: { orderBy: { sortOrder: 'asc' } },
        user: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            suspendedAt: true,
            profile: {
              select: {
                businessName: true,
                photoUrl: true,
                coverPhotoUrl: true,
                area: true,
                county: true,
                description: true,
                hours: true,
                moderationStatus: true,
                lat: true,
                lng: true,
              },
            },
          },
        },
      },
    })
    if (!listing) throw new ApiError(404, 'This listing does not exist or has been removed')

    // Resolve the viewer once so owner/admin previews do not inflate public
    // engagement metrics. Moderation state is never leaked to unauthorized viewers.
    const viewer = await getSessionUser()
    if (listing.status === 'HIDDEN' || listing.user.suspendedAt || (listing.user.profile && listing.user.profile.moderationStatus !== 'ACTIVE')) {
      let privileged = Boolean(viewer && viewer.id === listing.userId)
      if (!privileged && viewer && isAdminUser(viewer)) {
        // Admin identity alone is not sufficient for cross-owner moderation
        // previews; require the same recent password + MFA proof as admin APIs.
        try {
          await requireAdmin()
          privileged = true
        } catch {
          privileged = false
        }
      }
      if (!privileged) throw new ApiError(404, 'This listing does not exist or has been removed')
    }

    // Keep the legacy all-time counter and a daily aggregate in sync for public
    // active listings. Wait for both writes to settle before the request-scoped
    // database client is released; metric failures never break the listing page.
    if (
      listing.status === 'ACTIVE' &&
      (!viewer || (viewer.id !== listing.userId && !isAdminUser(viewer)))
    ) {
      await Promise.allSettled([
        db.listing.update({ where: { id }, data: { viewCount: { increment: 1 } } }),
        recordListingDailyEvent({
          listingId: listing.id,
          ownerId: listing.userId,
          listingTitle: listing.title,
          event: 'VIEW',
        }),
      ])
    }

    // Telegram contact is public only as a boolean capability. Chat IDs,
    // Telegram identities and seller opt-in records never leave the server.
    const telegramSetting = await db.appSetting.findUnique({ where: { key: 'telegram:merchant:' + listing.userId } })
    let telegramContactEnabled = false
    if (telegramSetting) {
      try {
        const settings = JSON.parse(telegramSetting.value) as { enabled?: unknown; activatedAt?: unknown; chatId?: unknown }
        telegramContactEnabled = Boolean(listing.user.profile) && settings.enabled === true && typeof settings.activatedAt === 'string' && Number.isSafeInteger(settings.chatId)
      } catch { telegramContactEnabled = false }
    }

    // Return only the public seller identity fields needed by the listing page.
    // Do not spread the full User or BusinessProfile rows into a public response:
    // that would expose internal flags, legal-acceptance metadata, and private contact fields.
    return jsonOk({ listing: {
      ...serializeListing(listing),
      variants: listing.variants.map((variant) => ({
        ...variant,
        photos: (() => { try { const parsed = JSON.parse(variant.photos); return Array.isArray(parsed) ? parsed : [] } catch { return [] } })(),
      })),
      telegramContactEnabled,
      user: listing.user,
    } })
  })
}

// Edit (owner only). Status can only change through an explicitly allowed
// transition - a fulfilled listing never silently becomes active again.
export async function PATCH(request: NextRequest, { params }: Params) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await params
    const listing = await getOwnedListingOr404(id, user.id)

    // Read the body exactly once - a Request stream cannot be consumed twice.
    const body = await request.json().catch(() => {
      throw new ApiError(400, 'Request body must be valid JSON')
    })

    // Availability is an independent seller assertion, never inferred from quantity.
    if (typeof body === 'object' && body !== null && 'availabilityStatus' in body && Object.keys(body).length === 1) {
      const limit = await hit('listing:availability:user:' + user.id, 30, 60 * 60 * 1000)
      if (!limit.ok) throw new ApiError(429, 'Availability updates are limited. Please try again later.')
      const value = body.availabilityStatus
      const allowed = ['UNKNOWN', 'IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK']
      if (typeof value !== 'string' || !allowed.includes(value)) throw new ApiError(400, 'Choose a valid availability status.')
      if (listing.status !== 'ACTIVE') throw new ApiError(409, 'Only active listings can update availability.')
      const trackedStock = await db.businessProduct.findFirst({
        where: { listingId: id, userId: user.id, trackInventory: true, archived: false },
        select: { id: true },
      })
      if (trackedStock) {
        throw new ApiError(409, 'This listing availability is controlled by its linked tracked stock. Update the stock record instead.')
      }
      const changed = await db.listing.updateMany({ where: { id, userId: user.id, status: 'ACTIVE', updatedAt: listing.updatedAt }, data: { availabilityStatus: value, availabilityUpdatedAt: new Date() } })
      if (!changed.count) throw new ApiError(409, 'This listing changed while you were editing. Reload and try again.')
      const updated = await db.listing.findFirst({ where: { id, userId: user.id } })
      if (!updated) throw new ApiError(404, 'Listing not found')
      return jsonOk({ listing: serializeListing(updated) })
    }

    // Two shapes are accepted: field edits, or a deliberate status change.
    const hasStatusOnly = typeof body === 'object' && body !== null && 'status' in body && Object.keys(body).length === 1
    if (hasStatusOnly) {
      const data = parseStatus(body)
      if (!isTransitionAllowed(listing.status, data.status)) {
        throw new ApiError(409, `Cannot change a ${listing.status.toLowerCase()} listing to ${data.status.toLowerCase()}`)
      }
      // A seller cannot bypass the publication content rules by reposting an
      // older listing without editing its title or description first.
      if (data.status === 'ACTIVE') {
        const prohibited = findProhibitedItem(listing.title, listing.description)
        if (prohibited) {
          throw new ApiError(400, prohibited.message, {
            title: 'This listing cannot be republished - ' + prohibited.label.toLowerCase(),
          })
        }
      }
      // Reposting (EXPIRED/ARCHIVED → ACTIVE) is a deliberate act: it restarts
      // freshness and expiry. FULFILLED → ACTIVE never touches timestamps.
      const now = new Date()
      const repost = data.status === 'ACTIVE' && (listing.status === 'EXPIRED' || listing.status === 'ARCHIVED')
      const changed = await db.listing.updateMany({
        where: { id, userId: user.id, status: listing.status, updatedAt: listing.updatedAt },
        data: {
          status: data.status,
          ...(repost
            ? {
                refreshedAt: now,
                expiresAt: new Date(now.getTime() + LISTING_ACTIVE_DAYS * 24 * 60 * 60 * 1000),
                expiringNotifiedAt: null,
              }
            : {}),
        },
      })
      if (changed.count === 0) {
        await getOwnedListingOr404(id, user.id)
        throw new ApiError(409, 'This listing changed while you were editing. Reload and try again.')
      }
      const updated = await db.listing.findFirst({ where: { id, userId: user.id } })
      if (!updated) throw new ApiError(404, 'Listing not found')
      return jsonOk({ listing: updated })
    }

    const parsed = listingUpdateSchema.safeParse(body)
    if (!parsed.success) {
      throw new ApiError(400, 'Please fix the highlighted fields', fieldErrors(parsed.error))
    }
    const data = parsed.data

    if (data.availabilityStatus !== undefined) {
      const limit = await hit('listing:availability:user:' + user.id, 30, 60 * 60 * 1000)
      if (!limit.ok) throw new ApiError(429, 'Availability updates are limited. Please try again later.')
      const trackedStock = await db.businessProduct.findFirst({
        where: { listingId: id, userId: user.id, trackInventory: true, archived: false },
        select: { id: true },
      })
      if (trackedStock) {
        throw new ApiError(409, 'This listing availability is controlled by its linked tracked stock. Update the stock record instead.')
      }
    }

    // Field edits on a non-active listing would risk contradictory state -
    // the UI asks the owner to reactivate first.
    if (listing.status !== 'ACTIVE') {
      throw new ApiError(409, `This listing is ${listing.status.toLowerCase()}. Reactivate it before editing.`)
    }

    // Country changes re-normalize contact numbers and validate the location.
    const country = (data.country ?? listing.country) as CountryKey
    const def = countryDef(country)
    const county = data.county ?? listing.county
    if (!def.locations.includes(county)) {
      throw new ApiError(400, `Choose a district or region in ${def.name}`, {
        county: `Choose a district or region in ${def.name}`,
      })
    }

    // Prohibited items: edits get the same filter as publishing (an edit must
    // not become the loophole around the publish-time rejection).
    const banned = findProhibitedItem(
      data.title ?? listing.title,
      data.description ?? listing.description,
    )
    if (banned) {
      throw new ApiError(400, banned.message, {
        title: 'This listing cannot be published - ' + banned.label.toLowerCase(),
      })
    }
    const rawContactPhone = data.contactPhone ?? listing.contactPhone
    const contactPhone = normalizePhone(rawContactPhone, country)
    if (!contactPhone) {
      throw new ApiError(400, 'Enter a valid phone number for the selected country', {
        contactPhone: 'Invalid phone number for the selected country',
      })
    }
    const rawWhatsapp = 'contactWhatsapp' in data ? data.contactWhatsapp : listing.contactWhatsapp
    const contactWhatsapp = rawWhatsapp ? normalizePhone(rawWhatsapp, country) : null
    if (rawWhatsapp && !contactWhatsapp) {
      throw new ApiError(400, 'Enter a valid WhatsApp number for the selected country', {
        contactWhatsapp: 'Invalid WhatsApp number for the selected country',
      })
    }

    const mergedPhotos = 'photos' in data
      ? sanitizePhotos(data.photos)
      : sanitizePhotos(JSON.parse(listing.photos || '[]'))
    let storedPhotoMetadata: unknown = []
    try { storedPhotoMetadata = JSON.parse(listing.photoMetadata || '[]') } catch { storedPhotoMetadata = [] }

    const merged = {
      title: data.title ?? listing.title,
      description: data.description ?? listing.description,
      category: data.category ?? listing.category,
      taxonomyId: data.taxonomyId !== undefined ? data.taxonomyId : listing.taxonomyId,
      brand: data.brand !== undefined ? data.brand : listing.brand,
      model: data.model !== undefined ? data.model : listing.model,
      price: 'price' in data && data.price !== undefined ? data.price : listing.price,
      compareAtPrice: 'compareAtPrice' in data ? (data.compareAtPrice ?? null) : listing.compareAtPrice,
      currency: data.currency ?? listing.currency,
      priceNegotiable: data.priceNegotiable ?? listing.priceNegotiable,
      availabilityStatus: data.availabilityStatus ?? listing.availabilityStatus,
      availabilityUpdatedAt: data.availabilityStatus !== undefined ? new Date() : listing.availabilityUpdatedAt,
      collectionAvailable: data.collectionAvailable ?? listing.collectionAvailable,
      sellerDeliveryAvailable: data.sellerDeliveryAvailable ?? listing.sellerDeliveryAvailable,
      deliveryNotes: data.deliveryNotes !== undefined ? (data.deliveryNotes?.trim() || null) : listing.deliveryNotes,
      unit: 'unit' in data ? data.unit : listing.unit,
      quantity: 'quantity' in data ? data.quantity : listing.quantity,
      county,
      country,
      area: 'area' in data ? data.area : listing.area,
      contactPhone,
      contactWhatsapp,
      photos: JSON.stringify(mergedPhotos),
      photoMetadata: JSON.stringify(sanitizePhotoMetadata(data.photoMetadata ?? storedPhotoMetadata, mergedPhotos)),
    }

    if (merged.taxonomyId && (findTaxonomyNode(merged.taxonomyId) === undefined || taxonomyAncestors(merged.taxonomyId)[0]?.id !== merged.category)) {
      throw new ApiError(400, 'Choose a product type within the selected category', { taxonomyId: 'Choose a product type within the selected category' })
    }
    const mergedAttributes = data.attributes ?? listing.attributes
    if (merged.taxonomyId && !isValidTaxonomyAttributes(merged.taxonomyId, mergedAttributes)) {
      throw new ApiError(400, 'Remove attributes that do not belong to this product type', { attributes: 'Remove attributes that do not belong to this product type' })
    }
    if (merged.price === null && !merged.priceNegotiable) {
      throw new ApiError(400, 'Enter a price or mark it as negotiable', { price: 'Enter a price or mark it as negotiable' })
    }
    if (listingNeedsUnit(merged.category, merged.price) && merged.unit === null) {
      throw new ApiError(400, 'Choose the unit the price refers to', { unit: 'Choose the unit the price refers to' })
    }
    if (merged.quantity != null && !isQuantityAllowedForUnit(merged.quantity, merged.unit)) {
      throw new ApiError(400, 'Use a whole quantity for ' + merged.unit + ' products.', {
        quantity: 'Use a whole quantity for ' + merged.unit + ' products.',
      })
    }
    // Discounts are offer-only. Enforce this on the merged record so partial
    // PATCH requests cannot attach an old price to a REQUEST listing.
    if ((listing.type !== 'OFFER' || merged.category === 'services') && merged.compareAtPrice !== null) {
      throw new ApiError(400, 'Old-price discounts are only available for product offers', {
        compareAtPrice: 'Old-price discounts are only available for product offers',
      })
    }
    // Discount rules against the merged record (partials cannot be judged alone).
    if (merged.compareAtPrice !== null && merged.price === null) {
      throw new ApiError(400, 'Add the current price first - the old price only shows as a discount next to it', {
        compareAtPrice: 'Add the current price first - the old price only shows as a discount next to it',
      })
    }
    if (merged.compareAtPrice !== null && merged.price !== null && merged.compareAtPrice <= merged.price) {
      throw new ApiError(400, 'The old price must be higher than the current price', {
        compareAtPrice: 'The old price must be higher than the current price',
      })
    }

    const variantInputs = data.variants
    if (variantInputs !== undefined) {
      if (listing.type !== 'OFFER') {
        throw new ApiError(409, 'Only product offers can have purchasable variants.')
      }
      const seenOptions = new Set<string>()
      const seenSkus = new Set<string>()
      for (const variant of variantInputs) {
        const key = JSON.stringify(Object.entries(variant.options)
          .map(([name, value]) => [name.trim().toLowerCase(), value.trim().toLowerCase()])
          .sort(([a], [b]) => String(a).localeCompare(String(b))))
        if (seenOptions.has(key)) throw new ApiError(400, 'Each variant must have a unique option combination.')
        seenOptions.add(key)
        const sku = variant.sku?.trim().toLowerCase()
        if (sku && seenSkus.has(sku)) throw new ApiError(400, 'Each SKU must be unique within this product.')
        if (sku) seenSkus.add(sku)
      }
    }

    const nextPhotos = data.photos !== undefined ? sanitizePhotos(data.photos) : null
    let previousPhotos: string[] = []
    try {
      const parsed: unknown = JSON.parse(listing.photos)
      if (Array.isArray(parsed)) previousPhotos = parsed.filter((photo): photo is string => typeof photo === 'string')
    } catch {
      previousPhotos = []
    }
    const photosAdded = nextPhotos !== null && nextPhotos.some((photo) => !previousPhotos.includes(photo))

    const updated = await db.$transaction(async (tx) => {
      // Variant stock is denominated in the parent listing's unit. Lock the
      // parent row so unit changes serialize with the variant replacement API.
      await tx.$queryRaw`SELECT "id" FROM "Listing" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`
      const current = await tx.listing.findFirst({
        where: { id, userId: user.id },
        select: { updatedAt: true, status: true, unit: true, type: true },
      })
      if (!current) throw new ApiError(404, 'Listing not found')
      if (current.status !== 'ACTIVE') {
        throw new ApiError(409, `This listing is ${current.status.toLowerCase()}. Reactivate it before editing.`)
      }
      if (current.updatedAt.getTime() !== listing.updatedAt.getTime()) {
        throw new ApiError(409, 'This listing changed while you were editing. Reload and try again.')
      }

      // A one-to-one tracked stock link is valid only for a variantless offer.
      // Keep unit/currency stable while linked and keep variant stock independent.
      const linkedStock = await tx.businessProduct.findFirst({
        where: { listingId: id, userId: user.id },
        select: { id: true, unit: true, currency: true },
      })
      if (linkedStock && current.type !== 'OFFER') {
        throw new ApiError(409, 'This listing is linked to tracked stock. Unlink the stock record before changing it from a product offer.')
      }
      if (linkedStock && (
        linkedStock.unit.trim().toLowerCase() !== (merged.unit ?? '').trim().toLowerCase()
        || linkedStock.currency !== merged.currency
      )) {
        throw new ApiError(409, 'This listing is linked to a stock item. Unlink the stock record before changing its unit or currency.')
      }
      if (linkedStock && variantInputs !== undefined && variantInputs.length > 0) {
        throw new ApiError(409, 'This listing is linked to one stock item. Remove the link before adding product variants; each variant must own its inventory.')
      }

      if (merged.unit !== current.unit && variantInputs === undefined) {
        const variants = await tx.listingVariant.findMany({
          where: { listingId: id },
          select: { stockQuantity: true },
        })
        const hasIncompatibleVariantStock = variants.some((variant) =>
          variant.stockQuantity !== null
          && !isQuantityAllowedForUnit(variant.stockQuantity.toString(), merged.unit),
        )
        if (hasIncompatibleVariantStock) {
          throw new ApiError(409, 'Update variant stock quantities to match the new unit before changing this listing unit.')
        }
      }
      if (variantInputs !== undefined) {
        if (current.type !== 'OFFER') throw new ApiError(409, 'Only product offers can have purchasable variants.')
        for (const variant of variantInputs) {
          if (variant.stockQuantity !== undefined && variant.stockQuantity !== null
            && !isQuantityAllowedForUnit(variant.stockQuantity, merged.unit)) {
            throw new ApiError(400, 'Use a whole stock quantity for ' + merged.unit + ' variants.')
          }
        }
      }

      const changed = await tx.listing.updateMany({
        where: { id, userId: user.id, status: 'ACTIVE', updatedAt: listing.updatedAt },
        data: { ...merged, ...(data.attributes !== undefined ? { attributes: data.attributes } : {}) },
      })
      if (changed.count === 0) {
        throw new ApiError(409, 'This listing changed while you were editing. Reload and try again.')
      }
      if (variantInputs !== undefined) {
        await tx.listingVariant.deleteMany({ where: { listingId: id, listing: { is: { userId: user.id } } } })
        if (variantInputs.length > 0) {
          await tx.listingVariant.createMany({
            data: variantInputs.map((variant, index) => ({
              listingId: id,
              label: variant.label,
              options: variant.options,
              sku: variant.sku || null,
              price: variant.price ?? null,
              stockQuantity: variant.stockQuantity ?? null,
              trackInventory: variant.trackInventory,
              availabilityStatus: effectiveVariantAvailabilityStatus({
                trackInventory: variant.trackInventory,
                stockQuantity: variant.stockQuantity ?? null,
                reportedStatus: variant.availabilityStatus,
              }),
              photos: JSON.stringify(sanitizePhotos(variant.photos)),
              sortOrder: index,
            })),
          })
        }
      }
      const saved = await tx.listing.findFirst({ where: { id, userId: user.id } })
      if (!saved) throw new ApiError(404, 'Listing not found')
      return saved
    })
    if (photosAdded) {
      await db.merchantGrowthEvent.create({
        data: {
          userId: user.id,
          eventType: 'PRODUCT_PHOTO_ADDED',
          entityId: listing.id,
          idempotencyKey: `product-photo-added:${listing.id}:${Date.now()}`,
        },
      }).catch((err) => console.error('[growth-coach] product photo event recording failed:', err))
    }
    return jsonOk({ listing: serializeListing(updated) })
  })
}

// Delete (owner only).
export async function DELETE(_request: NextRequest, { params }: Params) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await params
    // Owner-scoped atomic delete avoids a check-then-delete race.
    const removed = await db.listing.deleteMany({ where: { id, userId: user.id } })
    if (removed.count === 0) throw new ApiError(404, 'Listing not found')
    return jsonOk({ ok: true })
  })
}

function parseStatus(body: unknown): { status: string } {
  const result = listingStatusSchema.safeParse(body)
  if (!result.success) throw new ApiError(400, 'Invalid status value')
  return result.data
}
