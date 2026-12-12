import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { saleCreateSchema } from '@/lib/business-records'
import { recordMerchantSale } from '@/lib/merchant-operations'
import { decodeCursor, encodeCursor } from '@/lib/pagination'

type SaleForResponse = {
  id: string
  status: string
  channel: string
  currency: string
  soldAt: Date
  notes: string | null
  createdAt: Date
  enquiryId: string | null
  attribution: string
  buyerConfirmedAt: Date | null
  buyerConfirmationChannel: string | null
  confirmations?: { deliveryStatus: string; outcome: string | null; expiresAt: Date; channel: string; createdAt: Date }[]
  movements?: { productId: string; type: string; quantityDelta: { toString(): string } }[]
  items: {
    id: string
    productId: string
    productName: string
    unit: string
    quantity: { toString(): string }
    unitPrice: { toString(): string }
    unitCost: { toString(): string } | null
    lineTotal: { toString(): string }
  }[]
}

function serializeSale(sale: SaleForResponse) {
  const trackedSaleProducts = new Set((sale.movements ?? []).filter((movement) => movement.type === 'SALE').map((movement) => movement.productId))
  const returnedByProduct = new Map<string, number>()
  for (const movement of sale.movements ?? []) {
    if (movement.type === 'RETURN') {
      returnedByProduct.set(movement.productId, (returnedByProduct.get(movement.productId) ?? 0) + Number(movement.quantityDelta))
    }
  }
  const items = sale.items.map((item) => {
    const quantity = Number(item.quantity)
    const alreadyReturned = returnedByProduct.get(item.productId) ?? 0
    return {
      ...item,
      quantity,
      unitPrice: Number(item.unitPrice),
      unitCost: item.unitCost === null ? null : Number(item.unitCost),
      lineTotal: Number(item.lineTotal),
      returnableQuantity: sale.status === 'COMPLETED' && trackedSaleProducts.has(item.productId) ? Math.max(0, Number((quantity - alreadyReturned).toFixed(3))) : 0,
    }
  })
  const grossProfit = items.every((item) => item.unitCost !== null)
    ? Number(items.reduce((sum, item) => sum + item.lineTotal - (item.unitCost! * item.quantity), 0).toFixed(2))
    : null

  // buyerKey is deliberately excluded from every public/seller API response.
  return {
    id: sale.id,
    status: sale.status,
    channel: sale.channel,
    currency: sale.currency,
    soldAt: sale.soldAt.toISOString(),
    notes: sale.notes,
    createdAt: sale.createdAt.toISOString(),
    enquiryId: sale.enquiryId,
    attribution: sale.attribution,
    buyerConfirmedAt: sale.buyerConfirmedAt?.toISOString() ?? null,
    buyerConfirmationChannel: sale.buyerConfirmationChannel,
    buyerConfirmationStatus: sale.buyerConfirmedAt ? 'CONFIRMED' : (() => {
      const latest = sale.confirmations?.[0]
      if (!latest) return 'NOT_REQUESTED'
      if (latest.outcome === 'DISPUTED') return 'DISPUTED'
      if (latest.outcome === 'EXPIRED' || latest.expiresAt <= new Date()) return 'EXPIRED'
      if (latest.deliveryStatus === 'FAILED') return 'DELIVERY_FAILED'
      return latest.deliveryStatus === 'SENT' ? 'AWAITING_BUYER' : 'NOT_REQUESTED'
    })(),
    items,
    revenue: Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2)),
    grossProfit,
  }
}

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const url = new URL(request.url)
    const takeRaw = Number(url.searchParams.get('limit') || 50)
    const take = Number.isInteger(takeRaw) ? Math.min(100, Math.max(1, takeRaw)) : 50
    const unattributedOnly = url.searchParams.get('unattributed') === 'true'
    const rawCursor = url.searchParams.get('cursor')
    const cursor = rawCursor ? decodeCursor(rawCursor, 3) : null
    if (rawCursor && !cursor) throw new ApiError(400, 'Invalid sales-history cursor')
    const soldAt = cursor ? new Date(cursor[0]!) : null
    const createdAt = cursor ? new Date(cursor[1]!) : null
    if ((soldAt && Number.isNaN(soldAt.getTime())) || (createdAt && Number.isNaN(createdAt.getTime()))) {
      throw new ApiError(400, 'Invalid sales-history cursor')
    }
    const sales = await db.sale.findMany({
      where: {
        userId: user.id,
        ...(unattributedOnly ? { status: 'COMPLETED', attribution: 'UNATTRIBUTED' } : {}),
        ...(cursor && soldAt && createdAt ? {
          OR: [
            { soldAt: { lt: soldAt } },
            { soldAt, createdAt: { lt: createdAt } },
            { soldAt, createdAt, id: { lt: cursor[2]! } },
          ],
        } : {}),
      },
      include: {
        items: true,
        confirmations: { orderBy: { createdAt: 'desc' }, take: 1 },
        movements: { where: { type: { in: ['SALE', 'RETURN'] } }, select: { productId: true, type: true, quantityDelta: true } },
      },
      orderBy: [{ soldAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
    })
    const hasMore = sales.length > take
    const page = hasMore ? sales.slice(0, take) : sales
    const last = page[page.length - 1]
    return jsonOk({
      sales: page.map((sale) => serializeSale(sale)),
      nextCursor: hasMore && last ? encodeCursor([last.soldAt.toISOString(), last.createdAt.toISOString(), last.id]) : null,
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const data = await parseBody(request, saleCreateSchema)
    const result = await recordMerchantSale(user.id, data)
    return jsonOk({ sale: serializeSale(result.sale), replayed: result.replayed }, result.replayed ? 200 : 201)
  })
}
