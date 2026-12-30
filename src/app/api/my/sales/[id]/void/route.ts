import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { saleVoidSchema } from '@/lib/business-records'
import { db } from '@/lib/db'
import { formatScaledInteger, toScaledInteger } from '@/lib/exact-decimal'
import { syncLinkedBusinessProductAvailability } from '@/lib/catalogue-inventory-sync'

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const { reason } = await parseBody(request, saleVoidSchema)

    const result = await db.$transaction(async (tx) => {
      // Returns lock this row before the related product row. Lock the same
      // sale first so return-vs-void races cannot add stock after a void.
      const lockedSale = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Sale" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`
      if (lockedSale.length === 0) throw new ApiError(404, 'Sale not found')

      const sale = await tx.sale.findFirst({
        where: { id, userId: user.id },
        include: { items: true },
      })
      if (!sale) throw new ApiError(404, 'Sale not found')
      if (sale.status !== 'COMPLETED') throw new ApiError(409, 'This sale has already been voided')

      const movements = await tx.stockMovement.findMany({
        where: { userId: user.id, saleId: sale.id, type: 'SALE' },
      })
      const returns = await tx.stockMovement.findMany({
        where: { userId: user.id, saleId: sale.id, type: 'RETURN' },
        select: { productId: true, quantityDelta: true },
      })
      const returnedByProduct = new Map<string, bigint>()
      for (const movement of returns) {
        const returned = toScaledInteger(movement.quantityDelta.toString(), 3)
        if (returned === null || returned < BigInt(0)) throw new ApiError(409, 'The recorded return quantity is invalid. Reconcile stock before voiding this sale.')
        returnedByProduct.set(
          movement.productId,
          (returnedByProduct.get(movement.productId) ?? BigInt(0)) + returned,
        )
      }

      // Restore only the quantity still out with the buyer. A linked return
      // already put returned goods back into stock and must not be reversed a
      // second time. The reversal itself is another immutable movement.
      for (const movement of movements) {
        const sold = toScaledInteger(movement.quantityDelta.toString(), 3)
        if (sold === null || sold > BigInt(0)) throw new ApiError(409, 'The recorded sale quantity is invalid. Reconcile stock before voiding this sale.')
        const originallySold = -sold
        const alreadyReturned = returnedByProduct.get(movement.productId) ?? BigInt(0)
        const reversal = originallySold - alreadyReturned
        if (reversal <= BigInt(0)) continue

        await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BusinessProduct" WHERE "id" = ${movement.productId} AND "userId" = ${user.id} FOR UPDATE`
        const reversalText = formatScaledInteger(reversal, 3)
        const restored = await tx.businessProduct.updateMany({
          where: { id: movement.productId, userId: user.id },
          data: { stockOnHand: { increment: reversalText } },
        })
        if (restored.count !== 1) throw new ApiError(409, 'The stock item for this sale is no longer available to restore.')
        await tx.stockMovement.create({
          data: {
            userId: user.id,
            productId: movement.productId,
            saleId: sale.id,
            type: 'CORRECTION',
            quantityDelta: reversalText,
            note: `Stock reversal for voided sale ${sale.id}`,
          },
        })
        await syncLinkedBusinessProductAvailability(tx, user.id, movement.productId)
      }

      const updated = await tx.sale.updateMany({
        where: { id: sale.id, userId: user.id, status: 'COMPLETED' },
        data: { status: 'VOIDED', notes: sale.notes ? `${sale.notes}\nVoided: ${reason}` : `Voided: ${reason}` },
      })
      if (updated.count !== 1) throw new ApiError(409, 'This sale has already been changed')
      const linkedConversions = await tx.affiliateConversion.findMany({
        where: { saleId: sale.id, status: { not: 'REVERSED' } },
        select: { id: true, mvpId: true, status: true },
      })
      for (const conversion of linkedConversions) {
        const changedReward = await tx.affiliateConversion.updateMany({
          where: { id: conversion.id, status: conversion.status },
          data: { status: 'REVERSED', statusReason: 'The linked sale was voided by the merchant: ' + reason },
        })
        if (changedReward.count !== 1) continue
        await tx.affiliateConversionEvent.create({
          data: { conversionId: conversion.id, actorId: user.id, eventType: 'REVERSED', reason: 'The linked sale was voided. Any payment already recorded remains historical evidence and is not automatically recovered.' },
        })
        await tx.notification.create({
          data: {
            userId: conversion.mvpId,
            type: 'MVP_REWARD_REVERSED',
            category: 'SOCIAL',
            priority: 'HIGH',
            title: 'A referred sale was voided',
            body: 'The shop voided the sale linked to this reward. Open your partner activity for the recorded reason.',
            actionUrl: '/#/mvps',
            actionLabel: 'View partner activity',
            dedupeKey: 'mvp-sale-voided:' + sale.id + ':' + conversion.id,
          },
        })
      }

      await tx.saleConfirmation.updateMany({
        where: { saleId: sale.id, usedAt: null, outcome: null },
        data: { outcome: 'EXPIRED', usedAt: new Date(), outcomeReason: 'The linked sale was voided.' },
      })
      return { id: sale.id, status: 'VOIDED' }
    })

    return jsonOk({ sale: result })
  })
}
