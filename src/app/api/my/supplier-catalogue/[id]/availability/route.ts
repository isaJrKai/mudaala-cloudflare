import { route, jsonOk, parseBody, requireSeller } from '@/lib/api'
import { supplierAvailabilityUpdateSchema } from '@/lib/wholesale-partnerships'
import { effectiveSupplierAvailability, updateSupplierAvailability } from '@/lib/merchant-operations'

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const supplier = await requireSeller('Sign in to update products you supply')
    const { id } = await context.params
    const update = await parseBody(request, supplierAvailabilityUpdateSchema)
    const item = await updateSupplierAvailability({
      supplierId: supplier.id,
      itemId: id,
      update,
    })
    return jsonOk({
      item: {
        ...item,
        availableQuantity: item.availableQuantity === null ? null : Number(item.availableQuantity),
        effectiveAvailabilityStatus: effectiveSupplierAvailability(item),
      },
    })
  })
}
