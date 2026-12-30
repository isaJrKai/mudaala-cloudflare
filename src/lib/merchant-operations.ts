import { ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { saleCreateSchema, saleRequestFingerprint, stockMovementSchema } from '@/lib/business-records'
import { canonicalDecimal, formatScaledInteger, roundLineTotalWhole, toScaledInteger } from '@/lib/exact-decimal'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'
import { syncLinkedBusinessProductAvailability } from './catalogue-inventory-sync'
import { z } from 'zod'

type StockInput = z.infer<typeof stockMovementSchema>
type SaleInput = z.infer<typeof saleCreateSchema>

function sameStockOperation(
  movement: { userId: string; productId: string; type: string; saleId: string | null; quantityDelta: { toString(): string }; note: string | null },
  input: { userId: string; productId: string; type: string; saleId: string | null; quantityDelta: string; note: string | null },
): boolean {
  const movementQuantity = toScaledInteger(movement.quantityDelta.toString(), 3)
  const inputQuantity = toScaledInteger(input.quantityDelta, 3)
  return movement.userId === input.userId
    && movement.productId === input.productId
    && movement.type === input.type
    && movement.saleId === input.saleId
    && movementQuantity !== null
    && inputQuantity !== null
    && movementQuantity === inputQuantity
    && movement.note === input.note
}

function stockKeyConflict(): never {
  throw new ApiError(409, 'This stock adjustment key has already been used for a different operation.')
}

/**
 * Shared, permission-neutral stock operation. The calling adapter must derive
 * merchantId from an authenticated merchant identity, never client input.
 * The balance mutation, movement record and idempotency receipt are atomic.
 */
export async function adjustMerchantStock(merchantId: string, productId: string, data: StockInput) {
  const add = data.type === 'RESTOCK' || data.type === 'RETURN'
    || ((data.type === 'ADJUSTMENT' || data.type === 'CORRECTION') && data.direction === 'ADD')
  const quantityScaled = toScaledInteger(data.quantity, 3)
  if (quantityScaled === null) throw new ApiError(400, 'Stock quantity precision is invalid.')
  const delta = add ? data.quantity : -data.quantity
  const quantityText = formatScaledInteger(quantityScaled, 3)
  const deltaText = formatScaledInteger(add ? quantityScaled : -quantityScaled, 3)
  const operation = {
    userId: merchantId,
    productId,
    type: data.type,
    saleId: data.saleId?.trim() || null,
    quantityDelta: deltaText,
    note: data.note?.trim() || null,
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

      // A linked return and a sale void must take the sale lock first. This
      // ensures the return either commits against a completed sale or is denied
      // after that sale has been voided; both paths use the same lock order.
      if (operation.saleId) {
        const lockedSale = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Sale" WHERE "id" = ${operation.saleId} AND "userId" = ${merchantId} FOR UPDATE`
        if (lockedSale.length === 0) throw new ApiError(404, 'Original sale not found')

        const sale = await tx.sale.findFirst({
          where: { id: operation.saleId, userId: merchantId, status: 'COMPLETED' },
          include: {
            items: true,
            movements: { where: { type: { in: ['SALE', 'RETURN'] } }, select: { productId: true, type: true, quantityDelta: true } },
          },
        })
        if (!sale) throw new ApiError(409, 'A return can only be linked to a completed sale')
        const saleItem = sale.items.find((item) => item.productId === productId)
        if (!saleItem) throw new ApiError(409, 'The selected sale does not contain this stock item')

        // A sale recorded while inventory tracking was off has no SALE stock
        // movement. Adding a linked return to the balance would create stock
        // that was never deducted, so require a physical count adjustment.
        const originalSaleMovement = await tx.stockMovement.findFirst({
          where: { userId: merchantId, productId, saleId: sale.id, type: 'SALE' },
          select: { id: true },
        })
        if (!originalSaleMovement) {
          throw new ApiError(409, 'This sale was recorded without stock tracking. Use a physical count adjustment after checking the actual stock.')
        }

        const priorReturns = await tx.stockMovement.aggregate({
          where: { userId: merchantId, productId, saleId: sale.id, type: 'RETURN' },
          _sum: { quantityDelta: true },
        })
        const alreadyReturned = toScaledInteger(priorReturns._sum.quantityDelta?.toString() ?? '0', 3)
        const soldQuantity = toScaledInteger(saleItem.quantity.toString(), 3)
        const requestedQuantity = toScaledInteger(data.quantity, 3)
        if (alreadyReturned === null || soldQuantity === null || requestedQuantity === null
          || requestedQuantity > soldQuantity - alreadyReturned) {
          throw new ApiError(409, 'Return quantity exceeds the remaining quantity on the original sale')
        }
      }

      // Serialize stock writes with product-unit and tracking-mode edits.
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BusinessProduct" WHERE "id" = ${productId} AND "userId" = ${merchantId} FOR UPDATE`

      const product = await tx.businessProduct.findFirst({
        where: { id: productId, userId: merchantId, archived: false },
        select: { id: true, unit: true },
      })
      if (!product) throw new ApiError(404, 'Active product not found')
      if (!isQuantityAllowedForUnit(data.quantity, product.unit)) {
        throw new ApiError(400, 'Use a whole quantity for ' + product.unit + ' stock.')
      }

      const changed = await tx.businessProduct.updateMany({
        where: {
          id: productId,
          userId: merchantId,
          ...(delta < 0 ? { stockOnHand: { gte: quantityText } } : {}),
        },
        data: {
          stockOnHand: delta > 0
            ? { increment: quantityText }
            : { decrement: quantityText },
        },
      })
      if (changed.count !== 1) throw new ApiError(409, 'There is not enough recorded stock for that adjustment')

      const movement = await tx.stockMovement.create({
        data: { ...operation, idempotencyKey: data.idempotencyKey ?? null },
      })
      await syncLinkedBusinessProductAvailability(tx, merchantId, productId)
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
          include: {
            items: true,
            movements: { where: { type: { in: ['SALE', 'RETURN'] } }, select: { productId: true, type: true, quantityDelta: true } },
          },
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

      // Lock every requested product in stable order before reading its
      // current tracking mode/unit. This serializes sales with product edits
      // and stock movements, including sales for products not tracking stock.
      for (const productId of [...productIds].sort()) {
        await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BusinessProduct" WHERE "id" = ${productId} AND "userId" = ${merchantId} FOR UPDATE`
      }

      const products = await tx.businessProduct.findMany({
        where: { userId: merchantId, id: { in: productIds }, archived: false },
        include: { listing: { select: { id: true, title: true } } },
      })
      if (products.length !== productIds.length) {
        throw new ApiError(400, 'One or more products are unavailable in your business catalogue')
      }
      const byId = new Map(products.map((product) => [product.id, product]))
      for (const item of data.items) {
        const product = byId.get(item.productId)!
        if (!isQuantityAllowedForUnit(item.quantity, product.unit)) {
          throw new ApiError(400, 'Use a whole sale quantity for ' + product.unit + ' products.')
        }
      }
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
        const quantityScaled = toScaledInteger(quantity, 3)
        const unitPriceScaled = toScaledInteger(unitPrice, 0)
        if (quantityScaled === null || unitPriceScaled === null) {
          throw new ApiError(409, 'This product price or sale quantity needs review before the sale can be recorded.')
        }
        const lineTotal = roundLineTotalWhole(quantityScaled, unitPriceScaled).toString()
        if (product.trackInventory) {
          const changed = await tx.businessProduct.updateMany({
            where: {
              id: product.id,
              userId: merchantId,
              archived: false,
              stockOnHand: { gte: formatScaledInteger(quantityScaled, 3) },
            },
            data: { stockOnHand: { decrement: formatScaledInteger(quantityScaled, 3) } },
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
            quantity: formatScaledInteger(quantityScaled, 3),
            unitPrice: unitPrice.toFixed(0),
            unitCost: product.costPrice === null ? null : canonicalDecimal(product.costPrice.toString(), 2),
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
              quantityDelta: formatScaledInteger(-quantityScaled, 3),
              note: 'Recorded sale ' + created.id,
            },
          })
          await syncLinkedBusinessProductAvailability(tx, merchantId, product.id)
        }
      }
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          items: true,
          movements: { where: { type: 'SALE' }, select: { productId: true, type: true, quantityDelta: true } },
        },
      })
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
