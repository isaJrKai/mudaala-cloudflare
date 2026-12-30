import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { businessProductUpdateSchema } from '@/lib/business-records'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'
import { canonicalDecimal } from '@/lib/exact-decimal'
import { visibleListingStatus } from '@/lib/listing-visibility'
import { clearLinkedBusinessProductAvailability, syncLinkedBusinessProductAvailability } from '@/lib/catalogue-inventory-sync'

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const data = await parseBody(request, businessProductUpdateSchema)

    let product
    try {
      product = await db.$transaction(async (tx) => {
        // Serialize edits with sales and stock movements. Those operations take
        // the same row lock before reading the product or writing its ledger.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BusinessProduct" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`
        if (locked.length === 0) throw new ApiError(404, 'Product not found')

        const existing = await tx.businessProduct.findFirst({ where: { id, userId: user.id } })
        if (!existing) throw new ApiError(404, 'Product not found')

        const [movementCount, saleItemCount] = await Promise.all([
          tx.stockMovement.count({ where: { productId: id, userId: user.id } }),
          tx.saleItem.count({ where: { productId: id } }),
        ])

        if (data.unit !== undefined && data.unit !== existing.unit && (movementCount > 0 || saleItemCount > 0)) {
          throw new ApiError(409, 'This product unit is part of its stock or sale history and cannot be changed. Create a new stock item or use an audited conversion.')
        }

        const nextUnit = data.unit ?? existing.unit
        const nextListingId = data.listingId !== undefined ? data.listingId : existing.listingId
        const isChangingListingLink = data.listingId !== undefined && data.listingId !== existing.listingId

        if (nextListingId) {
          // Lock the target listing before validating it. Listing edits also
          // lock this row, so a concurrent variant add cannot race this link.
          const lockedListing = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Listing" WHERE "id" = ${nextListingId} AND "userId" = ${user.id} FOR UPDATE`
          if (lockedListing.length === 0) throw new ApiError(404, 'Public listing not found')

          const linkedListing = await tx.listing.findFirst({
            where: { id: nextListingId, userId: user.id },
            select: { id: true, type: true, status: true, unit: true, currency: true, expiresAt: true },
          })
          if (!linkedListing) throw new ApiError(404, 'Public listing not found')
          if (isChangingListingLink && (linkedListing.type !== 'OFFER'
            || visibleListingStatus(linkedListing.status, linkedListing.expiresAt, new Date()) !== 'ACTIVE')) {
            throw new ApiError(409, 'Only your own active product offers can be linked to stock.')
          }
          if (linkedListing.type !== 'OFFER') {
            throw new ApiError(409, 'Only public product offers can be linked to business stock.')
          }
          if ((linkedListing.unit ?? '').trim().toLocaleLowerCase() !== nextUnit.trim().toLocaleLowerCase()
            || linkedListing.currency !== existing.currency) {
            throw new ApiError(409, 'The public listing and stock item must use the same unit and currency. No conversion or price sync is performed.')
          }

          const variantCount = await tx.listingVariant.count({ where: { listingId: nextListingId } })
          if (variantCount > 0) {
            throw new ApiError(409, 'This listing has separate variant stock. Link stock only to a product offer without variants.')
          }

          if (isChangingListingLink) {
            const alreadyLinked = await tx.businessProduct.findFirst({
              where: { listingId: nextListingId, id: { not: id } },
              select: { id: true },
            })
            if (alreadyLinked) throw new ApiError(409, 'That public listing is already linked to another stock item.')
          }
        }

        if (!isQuantityAllowedForUnit(Number(existing.stockOnHand), nextUnit)
          || !isQuantityAllowedForUnit(data.reorderLevel ?? Number(existing.reorderLevel), nextUnit)) {
          throw new ApiError(409, 'The saved stock or reorder quantity does not fit that unit. Reconcile the quantity before changing the unit.')
        }

        if (
          data.trackInventory !== undefined
          && data.trackInventory !== existing.trackInventory
          && (movementCount > 0 || saleItemCount > 0)
        ) {
          throw new ApiError(409, 'Inventory tracking cannot be changed after a sale or stock movement exists. Reconcile stock or create a new stock item.')
        }

        const updatedProduct = await tx.businessProduct.update({
          where: { id, userId: user.id },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.sku !== undefined ? { sku: data.sku?.trim() || null } : {}),
            ...(data.unit !== undefined ? { unit: data.unit } : {}),
            ...(data.sellingPrice !== undefined ? { sellingPrice: data.sellingPrice.toFixed(0) } : {}),
            ...(data.costPrice !== undefined ? { costPrice: data.costPrice === null ? null : canonicalDecimal(data.costPrice, 2)! } : {}),
            ...(data.trackInventory !== undefined ? { trackInventory: data.trackInventory } : {}),
            ...(data.reorderLevel !== undefined ? { reorderLevel: canonicalDecimal(data.reorderLevel, 3)! } : {}),
            ...(data.archived !== undefined ? { archived: data.archived } : {}),
            ...(data.listingId !== undefined ? { listingId: data.listingId } : {}),
          },
        })

        const inventorySourceRemoved = existing.trackInventory
          && existing.listingId !== null
          && (
            nextListingId !== existing.listingId
            || data.trackInventory === false
            || data.archived === true
          )
        if (inventorySourceRemoved) {
          await clearLinkedBusinessProductAvailability(tx, user.id, existing.listingId!)
        }
        await syncLinkedBusinessProductAvailability(tx, user.id, id)
        return updatedProduct
      })
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ApiError(409, 'That SKU is already used, or the public listing is already linked to a stock item.')
      }
      throw error
    }
    return jsonOk({
      product: {
        ...product,
        sellingPrice: Number(product.sellingPrice),
        costPrice: product.costPrice === null ? null : Number(product.costPrice),
        stockOnHand: Number(product.stockOnHand),
        reorderLevel: Number(product.reorderLevel),
        createdAt: product.createdAt.toISOString(),
        updatedAt: product.updatedAt.toISOString(),
      },
    })
  })
}
