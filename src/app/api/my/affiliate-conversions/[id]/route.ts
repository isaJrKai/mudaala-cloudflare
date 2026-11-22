import { Prisma } from '@prisma/client'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { mvpConversionUpdateSchema } from '@/lib/mvp-affiliates'

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const merchant = await requireSeller()
    const { id } = await context.params
    const data = await parseBody(request, mvpConversionUpdateSchema)
    const conversion = await db.affiliateConversion.findFirst({ where: { id, merchantId: merchant.id }, include: { sale: { select: { id: true, buyerConfirmedAt: true, status: true } } } })
    if (!conversion) throw new ApiError(404, 'Partner sale not found')

    let nextStatus = conversion.status
    let eventType: 'CLEARED' | 'PAID' | 'REVERSED' = data.action === 'CLEAR' ? 'CLEARED' : data.action === 'RECORD_PAYMENT' ? 'PAID' : 'REVERSED'
    const update: Prisma.AffiliateConversionUpdateManyMutationInput = {}
    if (data.action === 'CLEAR') {
      if (conversion.saleId && (!conversion.sale || conversion.sale.status !== 'COMPLETED' || !conversion.sale.buyerConfirmedAt)) {
        throw new ApiError(409, 'The buyer must confirm this linked sale before its partner reward can be cleared.')
      }
      if (!['PENDING', 'DISPUTED'].includes(conversion.status)) throw new ApiError(409, 'Only a waiting or resolved disputed reward can be cleared.')
      nextStatus = 'CLEARED'
      update.status = nextStatus
      update.clearedAt = new Date()
      update.statusReason = data.reason?.trim() || null
    } else if (data.action === 'RECORD_PAYMENT') {
      if (conversion.status !== 'CLEARED') throw new ApiError(409, 'Clear the reward before recording its payment.')
      nextStatus = 'PAID'
      update.status = nextStatus
      update.paidAt = new Date()
      update.paymentChannel = data.paymentChannel
      update.paymentReference = data.paymentReference
    } else {
      if (!['PENDING', 'CLEARED', 'DISPUTED'].includes(conversion.status)) throw new ApiError(409, 'This reward can no longer be reversed.')
      nextStatus = 'REVERSED'
      update.status = nextStatus
      update.statusReason = data.reason
    }
    const result = await db.$transaction(async (tx) => {
      const changed = await tx.affiliateConversion.updateMany({
        where: { id, merchantId: merchant.id, status: conversion.status },
        data: update,
      })
      if (changed.count !== 1) throw new ApiError(409, 'This partner reward has changed. Refresh and try again.')
      const updated = await tx.affiliateConversion.findUniqueOrThrow({ where: { id } })
      await tx.affiliateConversionEvent.create({
        data: { conversionId: id, actorId: merchant.id, eventType, reason: data.action === 'REVERSE' ? data.reason : data.action === 'CLEAR' ? (data.reason || 'Merchant confirmed the customer terms are complete.') : 'Merchant recorded a direct payment. This is a merchant record, not a payment verified by Mudaala.' },
      })
      await tx.notification.create({
        data: {
          userId: conversion.mvpId,
          type: data.action === 'CLEAR' ? 'MVP_REWARD_CLEARED' : data.action === 'RECORD_PAYMENT' ? 'MVP_REWARD_PAID' : 'MVP_REWARD_REVERSED',
          category: 'SOCIAL',
          priority: data.action === 'RECORD_PAYMENT' ? 'HIGH' : 'NORMAL',
          title: data.action === 'CLEAR' ? 'Your partner reward is ready' : data.action === 'RECORD_PAYMENT' ? 'The shop recorded your partner payment' : 'A partner reward was cancelled',
          body: data.action === 'CLEAR' ? 'The shop has cleared your reward. Contact them if you need to arrange payment.' : data.action === 'RECORD_PAYMENT' ? 'The shop recorded a direct payment. Check the reference and confirm it reached you.' : 'The shop recorded a reason for cancelling this reward. Open your partner activity for details.',
          actionUrl: '/#/mvps',
          actionLabel: 'View partner activity',
          dedupeKey: 'mvp-reward-event:' + id + ':' + eventType,
        },
      })
      return updated
    })
    return jsonOk({
      conversion: {
        ...result,
        quantity: Number(result.quantity),
        productSubtotal: Number(result.productSubtotal),
        commissionAmount: Number(result.commissionAmount),
      },
      note: data.action === 'RECORD_PAYMENT' ? 'Payment recorded by the shop. Mudaala has not independently verified the transfer.' : undefined,
    })
  })
}
