import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { getOwnedListingOr404, sanitizePhotos } from '@/lib/listings'
import { toScaledInteger } from '@/lib/exact-decimal'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'

type Params = { params: Promise<{ id: string }> }

const variantSchema = z.object({
  label: z.string().trim().min(1).max(120),
  options: z.record(z.string(), z.string().trim().min(1).max(80)).refine((value) => Object.keys(value).length > 0),
  sku: z.string().trim().min(1).max(64).nullable().optional(),
  price: z.number().int('Enter a whole amount in Ugandan shillings').min(1).max(100_000_000).nullable().optional(),
  stockQuantity: z.number().finite().min(0).nullable().optional()
    .refine((value) => value == null || toScaledInteger(value, 3) !== null, 'Stock quantity must have at most three decimal places'),
  trackInventory: z.boolean().default(false),
  availabilityStatus: z.enum(['UNKNOWN', 'IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK']).default('UNKNOWN'),
  photos: z.array(z.string().trim().min(1).max(2048)).max(8).default([]),
})
const bodySchema = z.object({ variants: z.array(variantSchema).max(100) })

// Replace a listing's variant set as one owner-scoped transaction. Existing
// enquiries retain their JSON snapshot even if a seller later removes a variant.
export async function PUT(_request: Request, { params }: Params) {
  return route(async () => {
    const seller = await requireSeller()
    const { id } = await params
    const listing = await getOwnedListingOr404(id, seller.id)
    if (listing.type !== 'OFFER' || listing.status !== 'ACTIVE') {
      throw new ApiError(409, 'Only active offers can have purchasable variants.')
    }
    const body = await parseBody(_request, bodySchema)
    const seen = new Set<string>()
    const seenSkus = new Set<string>()
    for (const variant of body.variants) {
      if (variant.trackInventory && (variant.stockQuantity === undefined || variant.stockQuantity === null)) {
        throw new ApiError(400, 'Enter a stock quantity when inventory tracking is enabled.')
      }
      if (variant.stockQuantity !== undefined && variant.stockQuantity !== null
        && !isQuantityAllowedForUnit(variant.stockQuantity, listing.unit)) {
        throw new ApiError(400, 'Use a whole stock quantity for ' + listing.unit + ' variants.')
      }
      const key = JSON.stringify(Object.entries(variant.options)
        .map(([name, value]) => [name.trim().toLowerCase(), value.trim().toLowerCase()])
        .sort(([a], [b]) => String(a).localeCompare(String(b))))
      if (seen.has(key)) throw new ApiError(400, 'Each variant must have a unique option combination.')
      seen.add(key)
      const normalizedSku = variant.sku?.trim().toLowerCase()
      if (normalizedSku && seenSkus.has(normalizedSku)) throw new ApiError(400, 'Each SKU must be unique within this product.')
      if (normalizedSku) seenSkus.add(normalizedSku)
    }

    await db.$transaction(async (tx) => {
      // Serialize variant replacement with parent listing unit changes. A
      // stale pre-transaction listing read must never authorize stock in the
      // wrong unit after another seller request has changed the parent.
      await tx.$queryRaw`SELECT "id" FROM "Listing" WHERE "id" = ${id} AND "userId" = ${seller.id} FOR UPDATE`
      const currentListing = await tx.listing.findFirst({
        where: { id, userId: seller.id },
        select: { type: true, status: true, unit: true },
      })
      if (!currentListing || currentListing.type !== 'OFFER' || currentListing.status !== 'ACTIVE') {
        throw new ApiError(409, 'Only active offers can have purchasable variants.')
      }
      for (const variant of body.variants) {
        if (variant.stockQuantity !== undefined && variant.stockQuantity !== null
          && !isQuantityAllowedForUnit(variant.stockQuantity, currentListing.unit)) {
          throw new ApiError(400, 'Use a whole stock quantity for ' + currentListing.unit + ' variants.')
        }
      }
      await tx.listingVariant.deleteMany({ where: { listingId: id, listing: { is: { userId: seller.id } } } })
      if (body.variants.length) {
        await tx.listingVariant.createMany({
          data: body.variants.map((variant, index) => ({
            listingId: id,
            label: variant.label,
            options: variant.options,
            sku: variant.sku || null,
            price: variant.price ?? null,
            stockQuantity: variant.stockQuantity ?? null,
            trackInventory: variant.trackInventory,
            availabilityStatus: variant.availabilityStatus,
            photos: JSON.stringify(sanitizePhotos(variant.photos)),
            sortOrder: index,
          })),
        })
      }
    })

    const variants = await db.listingVariant.findMany({
      where: { listingId: id },
      orderBy: { sortOrder: 'asc' },
    })
    return jsonOk({ variants: variants.map((variant) => ({
      ...variant,
      photos: (() => { try { const parsed = JSON.parse(variant.photos); return Array.isArray(parsed) ? parsed : [] } catch { return [] } })(),
    })) })
  })
}
