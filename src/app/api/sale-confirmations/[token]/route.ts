import { Prisma } from '@prisma/client'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ token: string }> }
const responseSchema = z.object({
  action: z.enum(['CONFIRM', 'DISPUTE']),
  reason: z.string().trim().min(10).max(600).optional(),
}).superRefine((data, ctx) => {
  if (data.action === 'DISPUTE' && !data.reason) {
    ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Tell the shop what went wrong.' })
  }
})

function tokenDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

function buyerKeyFor(sale: { enquiry: { shopperId: string | null; buyerTelegramHash: string | null } | null }): string | null {
  const secret = process.env.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENC_KEY
  const identity = sale.enquiry?.shopperId
    ? 'shopper:' + sale.enquiry.shopperId
    : sale.enquiry?.buyerTelegramHash
      ? 'telegram:' + sale.enquiry.buyerTelegramHash
      : null
  if (!secret || !identity) return null
  return createHmac('sha256', secret)
    .update('mudaala:sale-buyer:v1:', 'utf8')
    .update(identity, 'utf8')
    .digest('hex')
}

async function loadConfirmation(token: string) {
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null
  return db.saleConfirmation.findUnique({
    where: { tokenHash: tokenDigest(token) },
    include: {
      sale: {
        include: {
          items: { select: { productName: true, quantity: true, unit: true, lineTotal: true } },
          user: { select: { name: true, profile: { select: { businessName: true } } } },
          enquiry: { select: { shopperId: true, buyerTelegramHash: true } },
        },
      },
    },
  })
}

function saleSummary(confirmation: NonNullable<Awaited<ReturnType<typeof loadConfirmation>>>) {
  const sale = confirmation.sale
  return {
    merchantName: sale.user.profile?.businessName?.trim() || sale.user.name,
    currency: sale.currency,
    soldAt: sale.soldAt.toISOString(),
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: Number(item.quantity),
      unit: item.unit,
      lineTotal: Number(item.lineTotal),
    })),
    total: sale.items.reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0)).toNumber(),
  }
}

export async function GET(_request: Request, context: Context) {
  return route(async () => {
    const { token } = await context.params
    const confirmation = await loadConfirmation(token)
    if (!confirmation || confirmation.deliveryStatus !== 'SENT') throw new ApiError(404, 'This buyer confirmation link is not available.')
    const digest = tokenDigest(token)
    const limit = await hit('sale-confirmation:view:' + digest.slice(0, 32), 30, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Too many attempts. Open the original message and try again later.')

    if (!confirmation.usedAt && confirmation.expiresAt <= new Date()) {
      await db.saleConfirmation.updateMany({
        where: { id: confirmation.id, usedAt: null, outcome: null },
        data: { outcome: 'EXPIRED', usedAt: new Date(), outcomeReason: 'The confirmation link expired.' },
      })
      return jsonOk({ status: 'EXPIRED', sale: saleSummary(confirmation) })
    }
    const status = confirmation.outcome || (confirmation.sale.status === 'VOIDED' ? 'EXPIRED' : 'PENDING')
    const response = jsonOk({
      status,
      expiresAt: confirmation.expiresAt.toISOString(),
      sale: saleSummary(confirmation),
    })
    response.headers.set('Cache-Control', 'no-store, max-age=0')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  })
}

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const { token } = await context.params
    const digest = tokenDigest(token)
    const limit = await hit('sale-confirmation:respond:' + digest.slice(0, 32), 5, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Too many attempts. Open the original message and try again later.')
    const data = await parseBody(request, responseSchema)
    const confirmation = await loadConfirmation(token)
    if (!confirmation || confirmation.deliveryStatus !== 'SENT') throw new ApiError(404, 'This buyer confirmation link is not available.')
    if (confirmation.outcome && confirmation.usedAt) return jsonOk({ status: confirmation.outcome, replayed: true })
    const now = new Date()
    if (confirmation.expiresAt <= now) {
      await db.saleConfirmation.updateMany({
        where: { id: confirmation.id, usedAt: null, outcome: null },
        data: { outcome: 'EXPIRED', usedAt: now, outcomeReason: 'The confirmation link expired.' },
      })
      throw new ApiError(410, 'This confirmation link has expired. Ask the shop to send a new one.')
    }
    if (confirmation.sale.status !== 'COMPLETED') throw new ApiError(409, 'This sale is no longer awaiting buyer confirmation.')

    const buyerKey = data.action === 'CONFIRM' ? buyerKeyFor(confirmation.sale) : null
    const status = data.action === 'CONFIRM' ? 'CONFIRMED' : 'DISPUTED'
    await db.$transaction(async (tx) => {
      const claimed = await tx.saleConfirmation.updateMany({
        where: {
          id: confirmation.id,
          deliveryStatus: 'SENT',
          outcome: null,
          usedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: 5 },
        },
        data: {
          outcome: status,
          outcomeReason: data.action === 'DISPUTE' ? data.reason : null,
          usedAt: now,
          attempts: { increment: 1 },
        },
      })
      if (claimed.count !== 1) throw new ApiError(409, 'This confirmation link has already been used or replaced.')

      if (data.action === 'CONFIRM') {
        const changed = await tx.sale.updateMany({
          where: { id: confirmation.saleId, status: 'COMPLETED', buyerConfirmedAt: null },
          data: {
            buyerConfirmedAt: now,
            buyerConfirmationChannel: confirmation.channel,
            buyerKey,
          },
        })
        if (changed.count !== 1) throw new ApiError(409, 'This sale has already received a buyer response.')
      }

      await tx.saleConfirmation.updateMany({
        where: { saleId: confirmation.saleId, id: { not: confirmation.id }, usedAt: null, outcome: null },
        data: { outcome: 'EXPIRED', usedAt: now, outcomeReason: 'Another buyer confirmation response was received.' },
      })

      await tx.notification.create({
        data: {
          userId: confirmation.sale.userId,
          type: data.action === 'CONFIRM' ? 'SALE_BUYER_CONFIRMED' : 'SALE_BUYER_DISPUTED',
          category: 'SOCIAL',
          priority: data.action === 'CONFIRM' ? 'NORMAL' : 'HIGH',
          title: data.action === 'CONFIRM' ? 'Buyer confirmed a recorded sale' : 'Buyer reported a problem with a sale',
          body: data.action === 'CONFIRM'
            ? 'A buyer confirmed receiving the goods recorded in your sales ledger.'
            : 'A buyer disputed a recorded sale. Review the sale and contact the customer through the original enquiry.',
          actionUrl: '/#/business',
          actionLabel: 'Review sale',
          dedupeKey: 'sale-buyer-response:' + confirmation.id,
        },
      })

      const conversion = await tx.affiliateConversion.findFirst({
        where: { saleId: confirmation.saleId },
        select: { id: true, mvpId: true, status: true },
      })
      if (conversion) {
        if (data.action === 'DISPUTE' && conversion.status === 'PENDING') {
          await tx.affiliateConversion.updateMany({
            where: { id: conversion.id, status: 'PENDING' },
            data: {
              status: 'DISPUTED',
              statusReason: 'Buyer disputed the linked trade: ' + data.reason,
            },
          })
        }
        await tx.affiliateConversionEvent.create({
          data: {
            conversionId: conversion.id,
            eventType: data.action === 'CONFIRM' ? 'BUYER_CONFIRMED' : 'BUYER_DISPUTED',
            reason: data.action === 'CONFIRM'
              ? 'The buyer confirmed the linked trade through a one-time Mudaala confirmation link.'
              : 'The buyer disputed the linked trade: ' + data.reason,
          },
        })
        await tx.notification.create({
          data: {
            userId: conversion.mvpId,
            type: data.action === 'CONFIRM' ? 'MVP_TRADE_BUYER_CONFIRMED' : 'MVP_TRADE_BUYER_DISPUTED',
            category: 'SOCIAL',
            priority: data.action === 'CONFIRM' ? 'NORMAL' : 'HIGH',
            title: data.action === 'CONFIRM' ? 'Buyer confirmed your referred trade' : 'Buyer disputed a referred trade',
            body: data.action === 'CONFIRM'
              ? 'The buyer confirmed the linked trade. The shop still needs to clear the reward under the accepted terms.'
              : 'The buyer reported a problem with the linked trade. The reward is on hold while the shop reviews it.',
            actionUrl: '/#/mvps',
            actionLabel: 'View partner activity',
            dedupeKey: 'mvp-buyer-response:' + confirmation.id,
          },
        })
      }
    })
    const response = jsonOk({ status })
    response.headers.set('Cache-Control', 'no-store, max-age=0')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  })
}
