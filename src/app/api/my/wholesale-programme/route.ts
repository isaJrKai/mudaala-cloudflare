import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { wholesaleProgrammeSaveSchema } from '@/lib/wholesale-partnerships'

type DecimalLike = { toNumber(): number }
type ProgrammeRecord = {
  openingOrderMinimum: DecimalLike | null
  reorderOrderMinimum: DecimalLike | null
  products: Array<{
    wholesalePrice: DecimalLike
    minimumQuantity: DecimalLike
    packIncrement: DecimalLike
  }>
}

function serializeProgramme<T extends ProgrammeRecord>(programme: T | null) {
  if (!programme) return null
  return {
    ...programme,
    openingOrderMinimum: programme.openingOrderMinimum?.toNumber() ?? null,
    reorderOrderMinimum: programme.reorderOrderMinimum?.toNumber() ?? null,
    products: programme.products.map((item) => ({
      ...item,
      wholesalePrice: item.wholesalePrice.toNumber(),
      minimumQuantity: item.minimumQuantity.toNumber(),
      packIncrement: item.packIncrement.toNumber(),
    })),
  }
}

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const programme = await db.wholesaleProgramme.findUnique({
      where: { wholesalerId: user.id },
      include: {
        criteria: { orderBy: { sortOrder: 'asc' } },
        products: {
          where: { isActive: true },
          include: { listing: { select: { id: true, title: true, description: true, category: true, price: true, unit: true, currency: true, photos: true, status: true } } },
          orderBy: { createdAt: 'asc' },
        },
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
    const profile = await db.businessProfile.findUnique({ where: { userId: user.id }, select: { moderationStatus: true, isSeed: true } })
    if (!profile || profile.moderationStatus !== 'ACTIVE' || profile.isSeed) {
      throw new ApiError(403, 'An active shop profile is required to manage a retailer programme.')
    }

    const listingIds = [...new Set(data.products.map((product) => product.listingId))]
    if (listingIds.length !== data.products.length) throw new ApiError(400, 'A product can only appear once in this programme.')
    if (listingIds.length) {
      const owned = await db.listing.findMany({
        where: {
          id: { in: listingIds }, userId: user.id, type: 'OFFER', status: 'ACTIVE',
          isSeed: false, expiresAt: { gt: new Date() },
        },
        select: { id: true, price: true },
      })
      if (owned.length !== listingIds.length) {
        throw new ApiError(400, 'Only your own active, published products can be added to a retailer programme.')
      }
      const referencePrices = new Map(owned.map((listing) => [listing.id, listing.price]))
      for (const product of data.products) {
        const listedPrice = referencePrices.get(product.listingId)
        if (listedPrice !== null && listedPrice !== undefined && product.wholesalePrice >= listedPrice) {
          throw new ApiError(400, 'Each wholesale price must be lower than that product’s current public listed price.')
        }
      }
    }

    const saved = await db.$transaction(async (tx) => {
      const existing = await tx.wholesaleProgramme.findUnique({ where: { wholesalerId: user.id }, select: { id: true } })
      const programme = existing
        ? await tx.wholesaleProgramme.update({
            where: { id: existing.id },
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
              where: { id: criterion.id },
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

      const keptListings: string[] = []
      for (const product of data.products) {
        await tx.wholesaleProgrammeProduct.upsert({
          where: { programmeId_listingId: { programmeId: programme.id, listingId: product.listingId } },
          create: {
            programmeId: programme.id, listingId: product.listingId,
            wholesalePrice: product.wholesalePrice, minimumQuantity: product.minimumQuantity,
            packIncrement: product.packIncrement,
          },
          update: {
            wholesalePrice: product.wholesalePrice, minimumQuantity: product.minimumQuantity,
            packIncrement: product.packIncrement, isActive: true,
          },
        })
        keptListings.push(product.listingId)
      }
      await tx.wholesaleProgrammeProduct.updateMany({
        where: { programmeId: programme.id, ...(keptListings.length ? { listingId: { notIn: keptListings } } : {}) },
        data: { isActive: false },
      })

      return tx.wholesaleProgramme.findUnique({
        where: { id: programme.id },
        include: {
          criteria: { orderBy: { sortOrder: 'asc' } },
          products: { where: { isActive: true }, include: { listing: { select: { id: true, title: true, category: true, photos: true, status: true } } } },
        },
      })
    })
    return jsonOk({ programme: serializeProgramme(saved) })
  })
}
