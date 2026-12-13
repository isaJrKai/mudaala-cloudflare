import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { businessProductUpdateSchema } from '@/lib/business-records'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'
import { canonicalDecimal } from '@/lib/exact-decimal'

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

        return tx.businessProduct.update({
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
          },
        })
      })
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ApiError(409, 'That SKU is already used by another product in your business')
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
