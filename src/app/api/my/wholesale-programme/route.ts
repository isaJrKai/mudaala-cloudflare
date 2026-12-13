import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { wholesaleProgrammeSaveSchema } from '@/lib/wholesale-partnerships'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'

function serializeProgramme(programme: any) {
  if (!programme) return null
  return {
    ...programme,
    openingOrderMinimum: programme.openingOrderMinimum?.toNumber() ?? null,
    reorderOrderMinimum: programme.reorderOrderMinimum?.toNumber() ?? null,
    products: programme.products.map((item: any) => {
      const source = item.listing ?? item.supplierCatalogueItem
      const productId = item.listingId ?? item.supplierCatalogueItemId
      return {
        ...item,
        listingId: productId, // Kept as the stable UI field; it is an opaque product id.
        listing: source ? {
          id: productId,
          title: source.title,
          description: source.description ?? '',
          category: source.category,
          price: item.listing?.price ?? null,
          unit: item.unit ?? source.unit ?? null,
          photos: source.photos ?? '[]',
          isPrivate: !item.listing,
          isPublicPreview: item.supplierCatalogueItem?.isPublicPreview ?? true,
        } : null,
        wholesalePrice: item.wholesalePrice.toNumber(),
        minimumQuantity: item.minimumQuantity.toNumber(),
        packIncrement: item.packIncrement.toNumber(),
        unit: item.unit ?? source?.unit ?? null,
      }
    }),
  }
}

const productInclude = {
  listing: { select: { id: true, title: true, description: true, category: true, price: true, unit: true, currency: true, photos: true, status: true } },
  supplierCatalogueItem: { select: { id: true, title: true, description: true, category: true, unit: true, photos: true, availabilityStatus: true, isPublicPreview: true } },
}

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const programme = await db.wholesaleProgramme.findUnique({
      where: { wholesalerId: user.id },
      include: {
        criteria: { orderBy: { sortOrder: 'asc' } },
        products: { where: { isActive: true }, include: productInclude, orderBy: { createdAt: 'asc' } },
      },
    })
    return jsonOk({ programme: serializeProgramme(programme) })
  })
}

export async function PUT(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const limit = await hit('wholesale-programme:save:' + user.id, 20, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have made several programme changes. Try again later.')
    const data = await parseBody(request, wholesaleProgrammeSaveSchema)
    const profile = await db.businessProfile.findUnique({
      where: { userId: user.id }, select: { id: true, moderationStatus: true, isSeed: true },
    })
    if (!profile || profile.moderationStatus !== 'ACTIVE' || profile.isSeed) {
      throw new ApiError(403, 'An active business profile is required to supply retailers.')
    }

    const productIds = [...new Set(data.products.map((product) => product.listingId))]
    if (productIds.length !== data.products.length) throw new ApiError(400, 'A product can only appear once in this supply offer.')

    const [ownedListings, ownedCatalogueItems] = productIds.length ? await Promise.all([
      db.listing.findMany({
        where: { id: { in: productIds }, userId: user.id, type: 'OFFER', status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } },
        select: { id: true, unit: true },
      }),
      db.supplierCatalogueItem.findMany({
        where: { id: { in: productIds }, supplierId: user.id, isActive: true },
        select: { id: true, unit: true },
      }),
    ]) : [[], []]
    const listingIds = new Set(ownedListings.map((item) => item.id))
    const catalogueIds = new Set(ownedCatalogueItems.map((item) => item.id))
    if (productIds.some((id) => listingIds.has(id) === catalogueIds.has(id))) {
      throw new ApiError(400, 'Choose only your own active retail products or products you have added to your supplier catalogue.')
    }
    const productUnits = new Map<string, string>()
    for (const product of [...ownedListings, ...ownedCatalogueItems]) {
      if (product.unit) productUnits.set(product.id, product.unit)
    }
    for (const product of data.products) {
      const actualUnit = product.unit?.trim() || productUnits.get(product.listingId)
      if (!actualUnit
        || !isQuantityAllowedForUnit(product.minimumQuantity, actualUnit)
        || !isQuantityAllowedForUnit(product.packIncrement, actualUnit)) {
        throw new ApiError(400, 'Minimum quantity and pack increment must match the product unit.')
      }
    }

    const saved = await db.$transaction(async (tx) => {
      // Serialize supplier-only storefront changes with product publication.
      await tx.$queryRaw<{ id: string }[]> `SELECT "id" FROM "BusinessProfile" WHERE "userId" = ${user.id} FOR UPDATE`
      const existing = await tx.wholesaleProgramme.findUnique({ where: { wholesalerId: user.id }, select: { id: true } })
      const programme = existing
        ? await tx.wholesaleProgramme.update({
            where: { id: existing.id, wholesalerId: user.id },
            data: {
              title: data.title, description: data.description, serviceArea: data.serviceArea ?? null,
              status: data.status, openingOrderMinimum: data.openingOrderMinimum ?? null,
              reorderOrderMinimum: data.reorderOrderMinimum ?? null, currency: 'UGX',
            },
          })
        : await tx.wholesaleProgramme.create({
            data: {
              wholesalerId: user.id, title: data.title, description: data.description,
              serviceArea: data.serviceArea ?? null, status: data.status,
              openingOrderMinimum: data.openingOrderMinimum ?? null,
              reorderOrderMinimum: data.reorderOrderMinimum ?? null, currency: 'UGX',
            },
          })

      const keptCriteria: string[] = []
      for (const [index, criterion] of data.criteria.entries()) {
        if (criterion.id) {
          const ownedCriterion = await tx.wholesaleCriterion.findFirst({
            where: { id: criterion.id, programmeId: programme.id }, select: { id: true },
          })
          if (ownedCriterion) {
            const updated = await tx.wholesaleCriterion.update({
              where: { id: criterion.id, programmeId: programme.id },
              data: {
                title: criterion.title, description: criterion.description,
                importance: criterion.importance, timing: criterion.timing,
                evidenceType: criterion.evidenceType, sortOrder: criterion.sortOrder ?? index,
                isActive: true,
              },
              select: { id: true },
            })
            keptCriteria.push(updated.id)
            continue
          }
        }
        const created = await tx.wholesaleCriterion.create({
          data: {
            programmeId: programme.id, title: criterion.title, description: criterion.description,
            importance: criterion.importance, timing: criterion.timing,
            evidenceType: criterion.evidenceType, sortOrder: criterion.sortOrder ?? index,
          },
          select: { id: true },
        })
        keptCriteria.push(created.id)
      }
      await tx.wholesaleCriterion.updateMany({
        where: { programmeId: programme.id, ...(keptCriteria.length ? { id: { notIn: keptCriteria } } : {}) },
        data: { isActive: false },
      })

      const existingProducts = await tx.wholesaleProgrammeProduct.findMany({
        where: { programmeId: programme.id },
        select: { id: true, listingId: true, supplierCatalogueItemId: true },
      })
      const existingByProductId = new Map(existingProducts.map((item) => [
        item.listingId ?? item.supplierCatalogueItemId ?? '', item.id,
      ]))
      const keptProductIds: string[] = []
      for (const product of data.products) {
        const isListing = listingIds.has(product.listingId)
        const existingProductId = existingByProductId.get(product.listingId)
        const productData = {
          wholesalePrice: product.wholesalePrice,
          minimumQuantity: product.minimumQuantity,
          packIncrement: product.packIncrement,
          unit: product.unit?.trim() || null,
          isActive: true,
        }
        if (existingProductId) {
          await tx.wholesaleProgrammeProduct.update({ where: { id: existingProductId, programmeId: programme.id }, data: productData })
        } else {
          await tx.wholesaleProgrammeProduct.create({
            data: {
              programmeId: programme.id,
              listingId: isListing ? product.listingId : null,
              supplierCatalogueItemId: isListing ? null : product.listingId,
              ...productData,
            },
          })
        }
        keptProductIds.push(product.listingId)
      }
      const removedProducts = existingProducts.filter((item) => {
        const id = item.listingId ?? item.supplierCatalogueItemId
        return id && !keptProductIds.includes(id)
      }).map((item) => item.id)
      if (removedProducts.length) {
        await tx.wholesaleProgrammeProduct.updateMany({ where: { id: { in: removedProducts }, programmeId: programme.id }, data: { isActive: false } })
      }

      // A supplier-only business does not need to expose an empty consumer shop.
      // Publishing a retail Listing later automatically reopens its shop page.
      if (data.status === 'ACTIVE' && productIds.some((id) => catalogueIds.has(id))) {
        const activeRetailListings = await tx.listing.count({
          where: { userId: user.id, type: 'OFFER', status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } },
        })
        if (activeRetailListings === 0) {
          await tx.businessProfile.update({ where: { id: profile.id, userId: user.id }, data: { retailStorefrontEnabled: false } })
        }
      }

      return tx.wholesaleProgramme.findUnique({
        where: { id: programme.id, wholesalerId: user.id },
        include: {
          criteria: { orderBy: { sortOrder: 'asc' } },
          products: { where: { isActive: true }, include: productInclude },
        },
      })
    })
    return jsonOk({ programme: serializeProgramme(saved) })
  })
}
