import { Prisma } from '@prisma/client'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { saleCreateSchema } from '@/lib/business-records'
import { recordMerchantSale } from '@/lib/merchant-operations'
import { decodeCursor, encodeCursor } from '@/lib/pagination'
import { formatScaledInteger, toScaledInteger } from '@/lib/exact-decimal'
import { buyerIdentityStatus } from '@/lib/sale-confirmation-evidence'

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
  buyerKey: string | null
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
  const returnedByProduct = new Map<string, bigint>()
  for (const movement of sale.movements ?? []) {
    if (movement.type === 'RETURN') {
      const quantity = toScaledInteger(movement.quantityDelta.toString(), 3)
      if (quantity !== null) {
        returnedByProduct.set(movement.productId, (returnedByProduct.get(movement.productId) ?? BigInt(0)) + quantity)
      }
    }
  }

  const items = sale.items.map((item) => {
    const quantityScaled = toScaledInteger(item.quantity.toString(), 3)
    const quantity = Number(item.quantity.toString())
    const alreadyReturned = returnedByProduct.get(item.productId) ?? BigInt(0)
    const remaining = quantityScaled === null || quantityScaled <= alreadyReturned
      ? BigInt(0)
      : quantityScaled - alreadyReturned
    const returnableQuantity = sale.status === 'COMPLETED' && trackedSaleProducts.has(item.productId)
      ? Number(formatScaledInteger(remaining, 3))
      : 0
    return {
      ...item,
      quantity,
      unitPrice: Number(item.unitPrice),
      unitCost: item.unitCost === null ? null : Number(item.unitCost),
      lineTotal: Number(item.lineTotal),
      returnableQuantity,
    }
  })

  // Decimal arithmetic keeps fractional internal costs exact while the
  // merchandise line totals and revenue remain whole UGX.
  const revenue = sale.items.reduce(
    (sum, item) => sum.add(new Prisma.Decimal(item.lineTotal.toString())),
    new Prisma.Decimal(0),
  )
  const grossProfit = sale.items.every((item) => item.unitCost !== null)
    ? sale.items.reduce((sum, item) => {
        const cost = new Prisma.Decimal(item.unitCost!.toString()).mul(new Prisma.Decimal(item.quantity.toString()))
        return sum.add(new Prisma.Decimal(item.lineTotal.toString()).sub(cost))
      }, new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toNumber()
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
    buyerConfirmationRequestChannel: sale.confirmations?.[0]?.channel ?? null,
    buyerConfirmationIdentity: sale.buyerConfirmedAt ? buyerIdentityStatus(sale.buyerKey) : null,
    buyerConfirmationStatus: sale.buyerConfirmedAt ? 'CONFIRMED' : (() => {
      const latest = sale.confirmations?.[0]
      if (!latest) return 'NOT_REQUESTED'
      if (latest.outcome === 'DISPUTED') return 'DISPUTED'
      if (latest.outcome === 'EXPIRED' || latest.expiresAt <= new Date()) return 'EXPIRED'
      if (latest.deliveryStatus === 'FAILED') return 'DELIVERY_FAILED'
      return ['SENT', 'READY'].includes(latest.deliveryStatus) ? 'AWAITING_BUYER' : 'NOT_REQUESTED'
    })(),
    items,
    revenue: revenue.toNumber(),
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
