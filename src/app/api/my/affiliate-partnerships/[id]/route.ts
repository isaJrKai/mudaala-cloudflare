import { randomBytes } from 'node:crypto'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { z } from 'zod'

type Context = { params: Promise<{ id: string }> }
const decisionSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT', 'REVOKE']) })

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const { decision } = await parseBody(request, decisionSchema)
    const result = await db.$transaction(async (tx) => {
      const partnership = await tx.affiliatePartnership.findFirst({
        where: { id, offer: { merchantId: user.id }, status: decision === 'REVOKE' ? { in: ['APPROVED', 'PAUSED'] } : 'PENDING' },
        include: { offer: { include: { listing: { select: { title: true } } } }, mvp: { select: { name: true } }, referral: true },
      })
      if (!partnership) throw new ApiError(404, 'This MVP request is no longer waiting for a response.')
      if (decision === 'REJECT') {
        const updated = await tx.affiliatePartnership.update({
          where: { id, offer: { is: { merchantId: user.id } } },
          data: { status: 'REJECTED' },
        })
        return { id: updated.id, status: updated.status, referralUrl: null }
      }
      if (decision === 'REVOKE') {
        const updated = await tx.affiliatePartnership.update({
          where: { id, offer: { is: { merchantId: user.id } } },
          data: { status: 'REVOKED', revokedAt: new Date() },
        })
        await tx.notification.create({
          data: {
            userId: partnership.mvpId,
            type: 'MVP_PARTNERSHIP_ENDED',
            category: 'SOCIAL',
            priority: 'NORMAL',
            title: 'A shop ended your MVP partnership',
            body: 'New recommendations for this product are no longer active. Any existing reward records remain available in your partner activity.',
            actionUrl: '/#/mvps',
            actionLabel: 'Open partner activity',
            dedupeKey: 'mvp-revoked:' + partnership.id,
          },
        })
        return { id: updated.id, status: updated.status, referralUrl: null }
      }
      const code = randomBytes(18).toString('base64url')
      const updated = await tx.affiliatePartnership.update({
        where: { id, offer: { is: { merchantId: user.id } } },
        data: {
          status: 'APPROVED',
          acceptedAt: new Date(),
          referral: partnership.referral ? undefined : { create: { code } },
        },
        include: { referral: { select: { code: true } } },
      })
      await tx.notification.create({
        data: {
          userId: partnership.mvpId,
          type: 'MVP_PARTNER_APPROVED',
          category: 'SOCIAL',
          priority: 'HIGH',
          title: 'A shop approved your MVP request',
          body: partnership.offer.listing.title + ' is ready for you to recommend. Open your partner page to share the product link.',
          actionUrl: '/#/mvps',
          actionLabel: 'Open your partner page',
          dedupeKey: 'mvp-approved:' + partnership.id,
        },
      })
      return { id: updated.id, status: updated.status, referralUrl: updated.referral ? 'https://mudaala.store/r/' + updated.referral.code : null }
    })
    return jsonOk({ partnership: result })
  })
}
