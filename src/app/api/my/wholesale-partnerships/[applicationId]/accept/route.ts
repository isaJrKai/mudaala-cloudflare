import { z } from 'zod'
import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { touchWholesaleConversation } from '@/lib/wholesale-conversations'
import { restoreWholesaleInboxForApplicationIncoming } from '@/lib/conversation-inbox-state'
import { WHOLESALE_TERMS_VERSION } from '@/lib/wholesale-partnerships'

type Context = { params: Promise<{ applicationId: string }> }
const acceptanceSchema = z.object({
  acceptTerms: z.literal(true),
  termsVersion: z.literal(WHOLESALE_TERMS_VERSION),
})

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const retailer = await requireUser('Sign in to accept this supplier’s terms')
    const { applicationId } = await context.params
    const limit = await hit('wholesale-partnership:accept:' + retailer.id, 20, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have accepted several partnership offers recently. Try again later.')
    const data = await parseBody(request, acceptanceSchema)
    const partnership = await db.wholesalePartnership.findFirst({
      where: { applicationId, retailerId: retailer.id, status: 'PENDING_ACCEPTANCE' },
      include: {
        programme: { select: { wholesalerId: true } },
        application: { select: { businessNameSnapshot: true } },
      },
    })
    if (!partnership) throw new ApiError(404, 'This partnership offer is not waiting for your acceptance.')

    const terms = partnership.termsSnapshot
    if (!terms || typeof terms !== 'object' || Array.isArray(terms) || !('termsVersion' in terms) || terms.termsVersion !== data.termsVersion) {
      throw new ApiError(409, 'These supplier terms have changed. Ask the supplier to send an updated offer.')
    }
    if (!('approvedStatus' in terms) || !['ACTIVE', 'CONDITIONAL'].includes(String(terms.approvedStatus))) {
      throw new ApiError(409, 'This supplier offer is no longer available. Contact the supplier.')
    }

    const acceptedStatus = String(terms.approvedStatus)
    const acceptedAt = new Date()
    const updated = await db.$transaction(async (tx) => {
      const result = await tx.wholesalePartnership.update({
        where: { id: partnership.id, applicationId, retailerId: retailer.id },
        data: { status: acceptedStatus, acceptedTermsAt: acceptedAt },
        select: { id: true, status: true, acceptedTermsAt: true },
      })
      const publicEvent = await tx.retailerApplicationEvent.create({
        data: {
          applicationId, actorId: retailer.id,
          eventType: 'WHOLESALE_TERMS_ACCEPTED',
          message: 'Retailer accepted the supplier’s stated prices, order minimums and prepaid terms.',
        },
        select: { createdAt: true },
      })
      await touchWholesaleConversation(tx, applicationId, publicEvent.createdAt, retailer.id)
      await restoreWholesaleInboxForApplicationIncoming(tx, applicationId, partnership.programme.wholesalerId, publicEvent.createdAt)
      await tx.notification.create({
        data: {
          userId: partnership.programme.wholesalerId,
          type: 'RETAILER_PARTNERSHIP_ACCEPTED', category: 'SOCIAL', priority: 'HIGH',
          title: 'A retailer accepted your partnership offer',
          body: partnership.application.businessNameSnapshot + ' accepted your supplier terms. The connection is now ' + acceptedStatus.toLowerCase() + '.',
          actionUrl: '/#/partnerships', actionLabel: 'View partnerships',
          dedupeKey: 'supplier-terms-accepted:' + partnership.id,
        },
      })
      return result
    })
    return jsonOk({ partnership: updated })
  })
}
