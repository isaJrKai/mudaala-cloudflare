import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { mvpDisputeSchema } from '@/lib/mvp-affiliates'

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const mvp = await requireUser('Sign in to contact the shop about a partner reward')
    const limit = await hit('mvp-dispute:user:' + mvp.id, 10, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have opened several reward questions recently. Try again later.')
    const { id } = await context.params
    const { reason } = await parseBody(request, mvpDisputeSchema)
    const conversion = await db.affiliateConversion.findFirst({ where: { id, mvpId: mvp.id } })
    if (!conversion) throw new ApiError(404, 'Partner reward not found')
    if (!['PENDING', 'CLEARED', 'PAID'].includes(conversion.status)) throw new ApiError(409, 'This reward cannot be disputed in its current state.')
    const updated = await db.$transaction(async (tx) => {
      const changed = await tx.affiliateConversion.updateMany({
        where: { id, mvpId: mvp.id, status: conversion.status },
        data: {
          status: 'DISPUTED',
          statusReason: reason,
          ...(conversion.status === 'PAID' ? { paidAt: null, paymentChannel: null, paymentReference: null, clearedAt: null } : {}),
        },
      })
      if (changed.count !== 1) throw new ApiError(409, 'This reward has changed. Refresh and try again.')
      await tx.affiliateConversionEvent.create({
        data: {
          conversionId: id,
          actorId: mvp.id,
          eventType: 'DISPUTED',
          reason,
          ...(conversion.status === 'PAID' ? { metadata: { previousPaymentChannel: conversion.paymentChannel, previousPaymentReference: conversion.paymentReference, previousPaidAt: conversion.paidAt?.toISOString() ?? null } } : {}),
        },
      })
      await tx.notification.create({
        data: {
          userId: conversion.merchantId,
          type: 'MVP_REWARD_DISPUTED',
          category: 'SOCIAL',
          priority: 'HIGH',
          title: 'An MVP has a question about a reward',
          body: 'Review the partner reward and respond in Mudaala.',
          actionUrl: '/#/mvps',
          actionLabel: 'Review reward',
          dedupeKey: 'mvp-dispute:' + id,
        },
      })
      return tx.affiliateConversion.findUniqueOrThrow({ where: { id } })
    })
    return jsonOk({ conversion: { id: updated.id, status: updated.status } })
  })
}
