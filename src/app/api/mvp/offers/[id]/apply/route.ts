import { randomBytes } from 'node:crypto'
import { route, jsonOk, requireUser, ApiError, parseBody } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { offerIsAvailable, mvpProgrammeTermsAcceptanceSchema } from '@/lib/mvp-affiliates'

type Context = { params: Promise<{ id: string }> }

export async function POST(_request: Request, context: Context) {
  return route(async () => {
    const user = await requireUser('Sign in to become an MVP')
    const limit = await hit('mvp-apply:user:' + user.id, 15, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have sent several partner requests recently. Try again later.')
    const acceptance = await parseBody(_request, mvpProgrammeTermsAcceptanceSchema)
    const { id } = await context.params
    const offer = await db.affiliateOffer.findUnique({
      where: { id },
      include: { listing: { select: { id: true, userId: true, title: true, status: true, type: true, isSeed: true, availabilityStatus: true, expiresAt: true, user: { select: { suspendedAt: true, profile: { select: { moderationStatus: true, isSeed: true } } } } } } },
    })
    const now = new Date()
    if (!offer || !offerIsAvailable(offer, now) || offer.listing.type !== 'OFFER' || offer.listing.status !== 'ACTIVE' || offer.listing.isSeed || offer.listing.availabilityStatus === 'OUT_OF_STOCK' || offer.listing.expiresAt <= now || offer.listing.user.suspendedAt || offer.listing.user.profile?.moderationStatus !== 'ACTIVE' || offer.listing.user.profile?.isSeed) {
      throw new ApiError(404, 'This opportunity is no longer available.')
    }
    if (acceptance.offerTermsText !== offer.termsText) throw new ApiError(409, 'The shop has updated these conditions. Review the latest offer terms and try again.')
    if (offer.merchantId === user.id) throw new ApiError(409, 'You cannot become an MVP for your own shop.')
    const existing = await db.affiliatePartnership.findUnique({
      where: { offerId_mvpId: { offerId: id, mvpId: user.id } },
      include: { referral: true },
    })
    if (existing) throw new ApiError(409, existing.status === 'PENDING' ? 'Your request is waiting for the shop to respond.' : 'You have already responded to this opportunity.')
    const approved = offer.applicationMode === 'OPEN'
    const partnership = await db.affiliatePartnership.create({
      data: {
        offerId: offer.id,
        mvpId: user.id,
        status: approved ? 'APPROVED' : 'PENDING',
        acceptedCommissionType: offer.commissionType,
        acceptedCommissionValue: offer.commissionValue,
        acceptedCurrency: offer.currency,
        acceptedTermsText: acceptance.offerTermsText,
        acceptedProgrammeTermsVersion: acceptance.programmeTermsVersion,
        acceptedProgrammeTermsAt: now,
        acceptedOfferTermsAt: now,
        acceptedAt: approved ? now : null,
        ...(approved ? { referral: { create: { code: randomBytes(18).toString('base64url') } } } : {}),
      },
      include: { referral: { select: { code: true } } },
    })
    await db.notification.create({
      data: {
        userId: offer.merchantId,
        type: approved ? 'MVP_PARTNER_JOINED' : 'MVP_PARTNER_REQUEST',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: approved ? 'A new Most Valuable Partner joined' : 'Someone wants to become an MVP',
        body: user.name + (approved ? ' has joined the partner offer for ' : ' has asked to recommend ') + offer.listing.title + '.',
        actionUrl: '/#/mvps',
        actionLabel: 'Open MVP partners',
        dedupeKey: 'mvp-partnership:' + partnership.id,
      },
    }).catch(() => undefined)
    return jsonOk({
      partnership: { id: partnership.id, status: partnership.status, referralUrl: partnership.referral ? 'https://mudaala.store/r/' + partnership.referral.code : null },
      message: approved ? 'You are now an MVP for this shop. Share your product link to get started.' : 'Your request has been sent to the shop.',
    }, 201)
  })
}
