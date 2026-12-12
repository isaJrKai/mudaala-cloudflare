import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'

type Params = { params: Promise<{ id: string }> }

const attributeSchema = z.object({
  key: z.string().trim().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  label: z.string().trim().min(1).max(80),
  valueType: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'MEASUREMENT']),
  textValue: z.string().trim().min(1).max(240).nullable(),
  numericValue: z.number().finite().min(-999_999_999_999).max(999_999_999_999).refine((value) => Math.round(value * 1_000_000) === value * 1_000_000).nullable(),
  booleanValue: z.boolean().nullable(),
  unit: z.string().trim().max(24).nullable(),
  displayOrder: z.number().int().min(0).max(40),
}).strict().superRefine((value, context) => {
  const valid =
    value.valueType === 'TEXT'
      ? value.textValue !== null && value.numericValue === null && value.booleanValue === null && value.unit === null
      : value.valueType === 'NUMBER'
        ? value.textValue === null && value.numericValue !== null && value.booleanValue === null && value.unit === null
        : value.valueType === 'BOOLEAN'
          ? value.textValue === null && value.numericValue === null && value.booleanValue !== null && value.unit === null
          : value.textValue === null && value.numericValue !== null && value.booleanValue === null && Boolean(value.unit?.trim())
  if (!valid) context.addIssue({ code: 'custom', message: 'The attribute value must match its declared type.' })
  if (value.valueType === 'MEASUREMENT' && value.numericValue !== null && value.numericValue <= 0) context.addIssue({ code: 'custom', message: 'Measurements must be greater than zero.' })
})

const tierSchema = z.object({
  minQuantity: z.number().positive().max(1_000_000).refine((value) => Math.round(value * 1000) === value * 1000),
  maxQuantity: z.number().positive().max(1_000_000).refine((value) => Math.round(value * 1000) === value * 1000).nullable(),
  unitPrice: z.number().int().min(0).max(100_000_000),
}).strict().refine((tier) => tier.maxQuantity === null || tier.maxQuantity > tier.minQuantity, {
  message: 'The upper quantity must be greater than the lower quantity.',
  path: ['maxQuantity'],
})

const merchandisingDataSchema = z.object({
  attributes: z.array(attributeSchema).max(40),
  priceTiers: z.array(tierSchema).max(10),
  imageRoles: z.record(z.string().max(2048), z.enum(['MODEL', 'PACKSHOT', 'SCENE', 'TECHNICAL', 'DETAIL'])).default({}),
}).strict().superRefine((value, context) => {
  const keys = value.attributes.map((attribute) => attribute.key)
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', message: 'Attribute keys must be unique.', path: ['attributes'] })
  }
  const orders = value.attributes.map((attribute) => attribute.displayOrder)
  if (new Set(orders).size !== orders.length) {
    context.addIssue({ code: 'custom', message: 'Attribute display positions must be unique.', path: ['attributes'] })
  }
  const tiers = [...value.priceTiers].sort((a, b) => a.minQuantity - b.minQuantity)
  for (let index = 1; index < tiers.length; index += 1) {
    const previous = tiers[index - 1]
    if (previous.maxQuantity === null || previous.maxQuantity >= tiers[index].minQuantity) {
      context.addIssue({ code: 'custom', message: 'Quantity price bands must not overlap.', path: ['priceTiers'] })
      break
    }
  }
})


/** Read the typed merchandising facts for one seller-owned offer listing. */
export async function GET(_request: Request, { params }: Params) {
  return route(async () => {
    const { id } = await params
    const user = await requireSeller('Sign in as the shop owner to manage product specifications.')
    const listing = await db.listing.findFirst({
      where: { id, userId: user.id, type: 'OFFER' },
      select: {
        id: true,
        photos: true,
        imageRoles: true,
        typedAttributes: {
          orderBy: { displayOrder: 'asc' },
          select: { key: true, label: true, valueType: true, textValue: true, numericValue: true, booleanValue: true, unit: true, displayOrder: true },
        },
        priceTiers: {
          orderBy: { sortOrder: 'asc' },
          select: { minQuantity: true, maxQuantity: true, unitPrice: true },
        },
      },
    })
    if (!listing) throw new ApiError(404, 'Product not found in your shop.')
    return jsonOk({
      listingId: listing.id,
      attributes: listing.typedAttributes.map((attribute) => ({
        ...attribute,
        numericValue: attribute.numericValue === null ? null : Number(attribute.numericValue),
      })),
      priceTiers: listing.priceTiers.map((tier) => ({
        minQuantity: Number(tier.minQuantity),
        maxQuantity: tier.maxQuantity === null ? null : Number(tier.maxQuantity),
        unitPrice: tier.unitPrice,
      })),
      imageRoles: listing.imageRoles && typeof listing.imageRoles === 'object' && !Array.isArray(listing.imageRoles) ? listing.imageRoles : {},
    })
  })
}

/** Replace the typed merchandising facts for one seller-owned offer listing. */
export async function PUT(request: Request, { params }: Params) {
  return route(async () => {
    const { id } = await params
    const user = await requireSeller('Sign in as the shop owner to update product specifications.')
    const data = await parseBody(request, merchandisingDataSchema)
    const listing = await db.listing.findFirst({
      where: { id, userId: user.id, type: 'OFFER' },
      select: { id: true, currency: true, photos: true },
    })
    if (!listing) throw new ApiError(404, 'Product not found in your shop.')

    const listingPhotos = (() => {
      try {
        const parsed: unknown = JSON.parse(listing.photos || '[]')
        return Array.isArray(parsed) ? parsed.filter((photo): photo is string => typeof photo === 'string') : []
      } catch { return [] }
    })()
    const unexpectedImageRoles = Object.keys(data.imageRoles).filter((url) => !listingPhotos.includes(url))
    if (unexpectedImageRoles.length) throw new ApiError(400, 'Image roles may only be assigned to photos already attached to this product.')
    const now = new Date()
    await db.$transaction(async (tx) => {
      await tx.listing.update({ where: { id: listing.id }, data: { imageRoles: data.imageRoles } })
      await tx.listingAttribute.deleteMany({ where: { listingId: listing.id } })
      await tx.listingPriceTier.deleteMany({ where: { listingId: listing.id } })
      if (data.attributes.length) {
        await tx.listingAttribute.createMany({
          data: data.attributes.map((attribute) => ({
            listingId: listing.id,
            ...attribute,
            createdAt: now,
            updatedAt: now,
          })),
        })
      }
      if (data.priceTiers.length) {
        await tx.listingPriceTier.createMany({
          data: [...data.priceTiers].sort((a, b) => a.minQuantity - b.minQuantity).map((tier, index) => ({
            listingId: listing.id,
            ...tier,
            currency: listing.currency,
            sortOrder: index,
            createdAt: now,
            updatedAt: now,
          })),
        })
      }
    })

    return jsonOk({
      listingId: listing.id,
      attributesSaved: data.attributes.length,
      priceTiersSaved: data.priceTiers.length,
    })
  })
}
