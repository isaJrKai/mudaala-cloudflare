import { Prisma } from '@prisma/client'
import type { Prisma as PrismaTypes } from '@prisma/client'

/**
 * Attach an MVP reward to the exact merchant sale created from an enquiry.
 * We only automate this when every sold BusinessProduct is explicitly linked
 * to the enquiry's listing. Unlinked stock records remain ordinary sales.
 */
export async function ensureSaleAffiliateConversion(
  tx: PrismaTypes.TransactionClient,
  saleId: string,
  merchantId: string,
  enquiryId: string,
): Promise<void> {
  const enquiry = await tx.enquiry.findFirst({
    where: { id: enquiryId, merchantId, affiliateReferralId: { not: null } },
    select: { id: true, listingId: true, affiliateReferralId: true },
  })
  if (!enquiry?.affiliateReferralId) return

  const sale = await tx.sale.findFirst({
    where: { id: saleId, userId: merchantId, status: 'COMPLETED' },
    include: { items: { include: { product: { select: { listingId: true } } } } },
  })
  if (!sale || sale.items.length === 0) return

  // The referral is for a specific listing, never the entire shop. Do not
  // attribute generic inventory or mixed-listing sales to a partner.
  if (!sale.items.every((item) => item.product.listingId === enquiry.listingId)) return

  const referral = await tx.affiliateReferral.findUnique({
    where: { id: enquiry.affiliateReferralId },
    include: {
      partnership: {
        include: {
          offer: {
            include: {
              listing: { select: { id: true, userId: true, currency: true } },
            },
          },
        },
      },
    },
  })
  if (!referral) return
  const partnership = referral.partnership
  const offer = partnership.offer
  if (
    offer.merchantId !== merchantId ||
    offer.listingId !== enquiry.listingId ||
    offer.listing.userId !== merchantId ||
    offer.listing.currency !== sale.currency ||
    partnership.acceptedCurrency !== sale.currency ||
    partnership.mvpId === merchantId
  ) return

  const quantity = sale.items.reduce((sum, item) => sum.add(item.quantity), new Prisma.Decimal(0))
  const subtotal = sale.items.reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
  const rate = new Prisma.Decimal(partnership.acceptedCommissionValue)
  const commission = partnership.acceptedCommissionType === 'PERCENT'
    ? subtotal.mul(rate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    : quantity.mul(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
  if (subtotal.lte(0) || quantity.lte(0) || commission.lte(0) || commission.gt(subtotal)) return

  const alreadyLinked = await tx.affiliateConversion.findUnique({ where: { saleId: sale.id }, select: { id: true } })
  if (alreadyLinked) return

  // Reconcile a manual MVP reward only when it is still waiting and has not
  // already been attached to another sale. A later purchase from the same
  // enquiry receives its own conversion row rather than being silently lost.
  const existing = await tx.affiliateConversion.findFirst({
    where: { merchantId, enquiryId, referralId: referral.id, saleId: null, status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  })
  if (existing) {
    const linked = await tx.affiliateConversion.updateMany({
      where: { id: existing.id, merchantId, saleId: null, status: 'PENDING' },
      data: {
        saleId: sale.id,
        quantity: quantity.toFixed(3),
        productSubtotal: subtotal.toFixed(2),
        commissionAmount: commission.toFixed(2),
      },
    })
    if (linked.count === 1) {
      await tx.affiliateConversionEvent.create({
        data: { conversionId: existing.id, actorId: merchantId, eventType: 'LINKED_TO_SALE', reason: 'Linked the waiting MVP reward to the exact recorded sale. Awaiting buyer confirmation.' },
      })
      return
    }
    const linkedByRetry = await tx.affiliateConversion.findUnique({ where: { saleId: sale.id }, select: { id: true } })
    if (linkedByRetry) return
  }

  const conversion = await tx.affiliateConversion.create({
    data: {
      referralId: referral.id,
      partnershipId: partnership.id,
      offerId: offer.id,
      merchantId,
      mvpId: partnership.mvpId,
      listingId: enquiry.listingId,
      enquiryId,
      saleId: sale.id,
      merchantOrderReference: null,
      idempotencyKey: 'sale:' + sale.id,
      quantity: quantity.toFixed(3),
      productSubtotal: subtotal.toFixed(2),
      commissionAmount: commission.toFixed(2),
      currency: sale.currency,
      commissionTypeSnapshot: partnership.acceptedCommissionType,
      commissionValueSnapshot: rate.toFixed(2),
      status: 'PENDING',
    },
  })
  await tx.affiliateConversionEvent.create({
    data: { conversionId: conversion.id, actorId: merchantId, eventType: 'SALE_RECORDED', reason: 'Merchant recorded a completed sale from this MVP enquiry. Buyer confirmation is still required before the reward can be cleared.' },
  })
  await tx.notification.create({
    data: {
      userId: partnership.mvpId,
      type: 'MVP_SALE_RECORDED',
      category: 'SOCIAL',
      priority: 'NORMAL',
      title: 'A shop recorded a sale from your recommendation',
      body: 'The sale is linked to your referral. Its reward is waiting for the buyer to confirm the trade.',
      actionUrl: '/#/mvps',
      actionLabel: 'View your activity',
      dedupeKey: 'mvp-sale:' + conversion.id,
    },
  })
}
