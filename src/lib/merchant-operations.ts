import { ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { saleCreateSchema, saleRequestFingerprint, stockMovementSchema } from '@/lib/business-records'
import { supplierAvailabilityUpdateSchema } from '@/lib/wholesale-partnerships'
import { z } from 'zod'

type StockInput = z.infer<typeof stockMovementSchema>
type SaleInput = z.infer<typeof saleCreateSchema>

function sameStockOperation(
  movement: { userId: string; productId: string; type: string; quantityDelta: { toString(): string }; note: string | null; sourceChannel: string },
  input: { userId: string; productId: string; type: string; quantityDelta: string; note: string | null; sourceChannel: string },
): boolean {
  return movement.userId === input.userId
    && movement.productId === input.productId
    && movement.type === input.type
    && Number(movement.quantityDelta).toFixed(3) === Number(input.quantityDelta).toFixed(3)
    && movement.note === input.note
    && movement.sourceChannel === input.sourceChannel
}

function stockKeyConflict(): never {
  throw new ApiError(409, 'This stock adjustment key has already been used for a different operation.')
}

/**
 * Shared, permission-neutral stock operation. The calling adapter must derive
 * merchantId from an authenticated merchant identity, never client input.
 * The balance mutation, movement record and idempotency receipt are atomic.
 */
export async function adjustMerchantStock(merchantId: string, productId: string, data: StockInput, sourceChannel: 'APP' | 'TELEGRAM' | 'WHATSAPP' | 'PHONE' | 'IN_PERSON' | 'OTHER' = 'APP') {
  const add = data.type === 'RESTOCK' || data.type === 'RETURN'
    || ((data.type === 'ADJUSTMENT' || data.type === 'CORRECTION') && data.direction === 'ADD')
  const delta = add ? data.quantity : -data.quantity
  const operation = {
    userId: merchantId,
    productId,
    type: data.type,
    quantityDelta: delta.toFixed(3),
    note: data.note?.trim() || null,
    sourceChannel,
  }

  if (data.idempotencyKey) {
    const previous = await db.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
    if (previous) {
      if (!sameStockOperation(previous, operation)) stockKeyConflict()
      return { movement: previous, replayed: true }
    }
  }

  try {
    return await db.$transaction(async (tx) => {
      if (data.idempotencyKey) {
        const previous = await tx.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
        if (previous) {
          if (!sameStockOperation(previous, operation)) stockKeyConflict()
          return { movement: previous, replayed: true }
        }
      }

      const product = await tx.businessProduct.findFirst({
        where: { id: productId, userId: merchantId, archived: false },
        select: { id: true },
      })
      if (!product) throw new ApiError(404, 'Active product not found')

      const changed = await tx.businessProduct.updateMany({
        where: {
          id: productId,
          userId: merchantId,
          ...(delta < 0 ? { stockOnHand: { gte: data.quantity.toFixed(3) } } : {}),
        },
        data: {
          stockOnHand: delta > 0
            ? { increment: data.quantity.toFixed(3) }
            : { decrement: data.quantity.toFixed(3) },
        },
      })
      if (changed.count !== 1) throw new ApiError(409, 'There is not enough recorded stock for that adjustment')

      const movement = await tx.stockMovement.create({
        data: { ...operation, idempotencyKey: data.idempotencyKey ?? null },
      })
      return { movement, replayed: false }
    })
  } catch (error) {
    if (data.idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const previous = await db.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
      if (previous) {
        if (!sameStockOperation(previous, operation)) stockKeyConflict()
        return { movement: previous, replayed: true }
      }
    }
    throw error
  }
}

/**
 * Shared sale transaction for web, Telegram and later agent adapters.
 * Authentication and role checks stay in the adapter; this service enforces
 * owner-scoped products, stock, currency, attribution and retry semantics.
 */
export async function recordMerchantSale(merchantId: string, data: SaleInput) {
  const fingerprint = saleRequestFingerprint(data)
  const productIds = data.items.map((item) => item.productId)
  try {
    return await db.$transaction(async (tx) => {
      if (data.idempotencyKey) {
        const previous = await tx.sale.findFirst({
          where: { userId: merchantId, idempotencyKey: data.idempotencyKey },
          include: { items: true },
        })
        if (previous) {
          if (!previous.requestFingerprint || previous.requestFingerprint !== fingerprint) {
            throw new ApiError(409, 'This request key has already been used with different or unverifiable sale details. Create a new key for a new sale.')
          }
          return { sale: previous, replayed: true }
        }
      }

      const enquiry = data.enquiryId
        ? await tx.enquiry.findUnique({
            where: { id: data.enquiryId },
            select: {
              id: true,
              merchantId: true,
              listingId: true,
              listing: { select: { title: true } },
              affiliateReferralId: true,
            },
          })
        : null
      if (data.enquiryId && (!enquiry || enquiry.merchantId !== merchantId)) {
        throw new ApiError(403, 'You cannot attribute a sale to that enquiry.')
      }

      const products = await tx.businessProduct.findMany({
        where: { userId: merchantId, id: { in: productIds }, archived: false },
        include: { listing: { select: { id: true, title: true } } },
      })
      if (products.length !== productIds.length) {
        throw new ApiError(400, 'One or more products are unavailable in your business catalogue')
      }
      const byId = new Map(products.map((product) => [product.id, product]))
      const currencies = new Set(products.map((product) => product.currency))
      if (currencies.size !== 1) throw new ApiError(400, 'Record separate sales for products in different currencies')

      if (enquiry) {
        for (const item of data.items) {
          const product = byId.get(item.productId)!
          if (product.listingId && product.listingId !== enquiry.listingId) {
            const productListing = product.listing?.title || product.listingId
            throw new ApiError(
              422,
              'Product "' + product.name + '" is linked to listing "' + productListing
                + '", but this enquiry is for listing "' + enquiry.listing.title + '".',
            )
          }
        }
      }

      const created = await tx.sale.create({
        data: {
          userId: merchantId,
          idempotencyKey: data.idempotencyKey ?? null,
          requestFingerprint: data.idempotencyKey ? fingerprint : null,
          channel: data.channel,
          currency: products[0]!.currency,
          soldAt: data.soldAt ? new Date(data.soldAt) : new Date(),
          notes: data.notes?.trim() || null,
          enquiryId: enquiry?.id ?? null,
          attribution: enquiry ? 'MUDAALA_ENQUIRY' : 'UNATTRIBUTED',
        },
      })
      for (const item of data.items) {
        const product = byId.get(item.productId)!
        const quantity = item.quantity
        const unitPrice = item.unitPrice ?? Number(product.sellingPrice)
        const lineTotal = (Math.round(quantity * unitPrice * 100) / 100).toFixed(2)
        if (product.trackInventory) {
          const changed = await tx.businessProduct.updateMany({
            where: {
              id: product.id,
              userId: merchantId,
              archived: false,
              stockOnHand: { gte: quantity.toFixed(3) },
            },
            data: { stockOnHand: { decrement: quantity.toFixed(3) } },
          })
          if (changed.count !== 1) {
            throw new ApiError(409, 'Not enough recorded stock for ' + product.name + '. Update stock before recording this sale.')
          }
        }
        await tx.saleItem.create({
          data: {
            saleId: created.id,
            productId: product.id,
            productName: product.name,
            unit: product.unit,
            quantity: quantity.toFixed(3),
            unitPrice: unitPrice.toFixed(2),
            unitCost: product.costPrice === null ? null : Number(product.costPrice).toFixed(2),
            lineTotal,
          },
        })
        if (product.trackInventory) {
          await tx.stockMovement.create({
            data: {
              userId: merchantId,
              productId: product.id,
              saleId: created.id,
              type: 'SALE',
              quantityDelta: (-quantity).toFixed(3),
              note: 'Recorded sale ' + created.id,
              sourceChannel: data.channel === 'MUDAALA' ? 'APP' : data.channel,
            },
          })
        }
      }
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: created.id }, include: { items: true } })
      if (enquiry) {
        const { ensureSaleAffiliateConversion } = await import('@/lib/sale-affiliates')
        await ensureSaleAffiliateConversion(tx, sale.id, merchantId, enquiry.id)
      }
      return { sale, replayed: false }
    })
  } catch (error) {
    // A competing request with the same key can win first; only its complete
    // transaction is returned, and only when its normalized payload matches.
    if (data.idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const previous = await db.sale.findFirst({
        where: { userId: merchantId, idempotencyKey: data.idempotencyKey },
        include: { items: true },
      })
      if (previous) {
        if (!previous.requestFingerprint || previous.requestFingerprint !== fingerprint) {
          throw new ApiError(409, 'This request key has already been used with different or unverifiable sale details. Create a new key for a new sale.')
        }
        return { sale: previous, replayed: true }
      }
    }
    throw error
  }
}


export async function updateSupplierAvailability(input: {
  supplierId: string
  itemId: string
  update: unknown
}) {
  const data = supplierAvailabilityUpdateSchema.parse(input.update)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + data.validHours * 60 * 60 * 1000)
  const updated = await db.supplierCatalogueItem.updateMany({
    where: { id: input.itemId, supplierId: input.supplierId, isActive: true },
    data: {
      availabilityStatus: data.availabilityStatus,
      availableQuantity: data.availabilityStatus === 'IN_STOCK' ? data.availableQuantity : null,
      availabilityConfirmedAt: now,
      availabilityExpiresAt: expiresAt,
    },
  })
  if (updated.count !== 1) throw new ApiError(404, 'Supplier product not found')
  return db.supplierCatalogueItem.findFirstOrThrow({
    where: { id: input.itemId, supplierId: input.supplierId },
    select: {
      id: true, title: true, unit: true, availabilityStatus: true,
      availableQuantity: true, availabilityConfirmedAt: true, availabilityExpiresAt: true,
      updatedAt: true,
    },
  })
}

export function effectiveSupplierAvailability(item: {
  availabilityStatus: string
  availabilityConfirmedAt?: Date | null
  availabilityExpiresAt?: Date | null
}, now = new Date()): string {
  if (!item.availabilityConfirmedAt || !item.availabilityExpiresAt || item.availabilityExpiresAt <= now) {
    return 'NEEDS_CONFIRMATION'
  }
  return item.availabilityStatus
}
