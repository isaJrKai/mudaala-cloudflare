import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { saleCreateSchema, saleRequestFingerprint } from '@/lib/business-records'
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
  const items = sale.items.map((item) => ({
    ...item,
    quantity: Number(item.quantity),
    unitPrice: Number(item.unitPrice),
    unitCost: item.unitCost === null ? null : Number(item.unitCost),
    lineTotal: Number(item.lineTotal),
  }))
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
      include: { items: true, confirmations: { orderBy: { createdAt: 'desc' }, take: 1 } },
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
    const fingerprint = saleRequestFingerprint(data)
    const productIds = data.items.map((item) => item.productId)
    let result
    try {
      result = await db.$transaction(async (tx) => {
        if (data.idempotencyKey) {
          const previous = await tx.sale.findFirst({
            where: { userId: user.id, idempotencyKey: data.idempotencyKey },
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
        if (data.enquiryId && (!enquiry || enquiry.merchantId !== user.id)) {
          throw new ApiError(403, 'You cannot attribute a sale to that enquiry.')
        }

        const products = await tx.businessProduct.findMany({
          where: { userId: user.id, id: { in: productIds }, archived: false },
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
            userId: user.id,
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
              where: { id: product.id, userId: user.id, archived: false, stockOnHand: { gte: quantity.toFixed(3) } },
              data: { stockOnHand: { decrement: quantity.toFixed(3) } },
            })
            if (changed.count !== 1) throw new ApiError(409, 'Not enough recorded stock for ' + product.name + '. Update stock before recording this sale.')
          }
          await tx.saleItem.create({
            data: {
              saleId: created.id, productId: product.id, productName: product.name, unit: product.unit,
              quantity: quantity.toFixed(3), unitPrice: unitPrice.toFixed(2),
              unitCost: product.costPrice === null ? null : Number(product.costPrice).toFixed(2), lineTotal,
            },
          })
          if (product.trackInventory) {
            await tx.stockMovement.create({
              data: { userId: user.id, productId: product.id, saleId: created.id, type: 'SALE', quantityDelta: (-quantity).toFixed(3), note: 'Recorded sale ' + created.id },
            })
          }
        }
        const sale = await tx.sale.findUniqueOrThrow({ where: { id: created.id }, include: { items: true } })
        if (enquiry) {
          const { ensureSaleAffiliateConversion } = await import('@/lib/sale-affiliates')
          await ensureSaleAffiliateConversion(tx, sale.id, user.id, enquiry.id)
        }
        return { sale, replayed: false }
      })
    } catch (error) {
      // If two retries arrive together, the unique key allows only one to
      // decrement stock. The losing request returns the winning record.
      if (data.idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const previous = await db.sale.findFirst({
          where: { userId: user.id, idempotencyKey: data.idempotencyKey },
          include: { items: true },
        })
        if (previous) {
          if (!previous.requestFingerprint || previous.requestFingerprint !== fingerprint) {
            throw new ApiError(409, 'This request key has already been used with different or unverifiable sale details. Create a new key for a new sale.')
          }
          return jsonOk({ sale: serializeSale(previous), replayed: true })
        }
      }
      throw error
    }
    return jsonOk({ sale: serializeSale(result.sale), replayed: result.replayed }, result.replayed ? 200 : 201)
  })
}
