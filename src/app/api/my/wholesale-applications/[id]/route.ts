import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { touchWholesaleConversation } from '@/lib/wholesale-conversations'
import { restoreWholesaleInboxForApplicationIncoming } from '@/lib/conversation-inbox-state'
import { retailerApplicationDecisionSchema, WHOLESALE_TERMS_VERSION } from '@/lib/wholesale-partnerships'

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const wholesaler = await requireSeller()
    const { id } = await context.params
    const limit = await hit('retailer-application:decision:' + wholesaler.id, 100, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Too many application updates. Try again later.')
    const data = await parseBody(request, retailerApplicationDecisionSchema)

    const application = await db.retailerApplication.findFirst({
      where: { id, programme: { wholesalerId: wholesaler.id } },
      include: {
        programme: {
          include: {
            products: { where: { isActive: true, OR: [{ listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } }, { supplierCatalogueItem: { is: { isActive: true } } }] }, include: { listing: { select: { id: true, title: true, description: true, category: true, price: true, unit: true, photos: true } }, supplierCatalogueItem: { select: { id: true, title: true, description: true, category: true, unit: true, photos: true } } } },
            criteria: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    })
    if (!application) throw new ApiError(404, 'This retailer application was not found.')
    if (['APPROVED', 'CONDITIONAL', 'DECLINED', 'WITHDRAWN'].includes(application.status)) {
      throw new ApiError(409, 'This application already has a final decision.')
    }

    const result = await db.$transaction(async (tx) => {
      const now = new Date()
      let status: string
      let publicMessage: string
      if (data.action === 'MARK_UNDER_REVIEW') {
        status = 'UNDER_REVIEW'
        publicMessage = 'The supplier has started reviewing your request.'
      } else if (data.action === 'REQUEST_INFORMATION') {
        status = 'NEEDS_INFORMATION'
        publicMessage = data.message
      } else if (data.action === 'DECLINE') {
        status = 'DECLINED'
        publicMessage = data.message
      } else {
        const availableIds = application.programme.products
          .map((item) => item.listingId ?? item.supplierCatalogueItemId)
          .filter((id): id is string => Boolean(id))
        const allowedIds = data.action === 'APPROVE'
          ? availableIds
          : data.allowedProductIds
        if (allowedIds.some((productId) => !availableIds.includes(productId)) || allowedIds.length === 0) {
          throw new ApiError(400, 'Choose only products currently included in your supply offer.')
        }
        status = data.action === 'APPROVE' ? 'APPROVED' : 'CONDITIONAL'
        publicMessage = data.action === 'APPROVE'
          ? 'Your request has been approved. Review and accept the supplier’s terms in Partnerships to get access.'
          : 'Your request has been approved with conditions. Review the supplier’s terms and selected products in Partnerships.'
        const programme = await tx.wholesaleProgramme.findUnique({ where: { id: application.programmeId } })
        if (!programme) throw new ApiError(404, 'This supplier offer is no longer available.')
        await tx.wholesalePartnership.create({
          data: {
            programmeId: programme.id,
            retailerId: application.retailerId,
            applicationId: application.id,
            status: 'PENDING_ACCEPTANCE',
            allowedProductIds: allowedIds,
            openingOrderMinimum: programme.openingOrderMinimum,
            reorderOrderMinimum: programme.reorderOrderMinimum,
            paymentMethod: 'PREPAID',
            conditionText: data.action === 'APPROVE_WITH_CONDITIONS' ? data.conditionText : null,
            termsSnapshot: {
              programmeTitle: programme.title,
              programmeDescription: programme.description,
              serviceArea: programme.serviceArea,
              termsVersion: WHOLESALE_TERMS_VERSION,
              approvedStatus: status === 'APPROVED' ? 'ACTIVE' : 'CONDITIONAL',
              currency: programme.currency,
              openingOrderMinimum: programme.openingOrderMinimum?.toString() ?? null,
              reorderOrderMinimum: programme.reorderOrderMinimum?.toString() ?? null,
              allowedProductIds: allowedIds,
              paymentMethod: 'PREPAID',
              products: application.programme.products
                .filter((item) => allowedIds.includes(item.listingId ?? item.supplierCatalogueItemId ?? ''))
                .map((item) => {
                  const source = item.listing ?? item.supplierCatalogueItem
                  return {
                    // Keep listingId as a compatibility key in immutable terms snapshots.
                    listingId: item.listingId ?? item.supplierCatalogueItemId,
                    title: source?.title ?? '',
                    description: source?.description ?? '',
                    category: source?.category ?? '',
                    photos: source?.photos ?? '[]',
                    listedPrice: item.listing?.price?.toString() ?? null,
                    unit: item.unit ?? source?.unit ?? null,
                    wholesalePrice: item.wholesalePrice.toString(),
                    minimumQuantity: item.minimumQuantity.toString(),
                    packIncrement: item.packIncrement.toString(),
                  }
                }),
              requirements: application.programme.criteria.map((item) => ({
                id: item.id, title: item.title, description: item.description,
                importance: item.importance, timing: item.timing,
                evidenceType: item.evidenceType,
              })),
            },
          },
        })
      }

      await tx.retailerApplication.update({
        where: { id: application.id, programme: { is: { wholesalerId: wholesaler.id } } },
        data: {
          status,
          informationRequest: data.action === 'REQUEST_INFORMATION' ? data.message : null,
          decisionReason: data.action === 'DECLINE' ? data.message : null,
          reviewerNote: 'internalNote' in data ? data.internalNote ?? null : null,
          reapplyAt: data.action === 'DECLINE' && data.reapplyAfterDays > 0
            ? new Date(now.getTime() + data.reapplyAfterDays * 24 * 60 * 60 * 1000)
            : null,
          decidedAt: ['APPROVED', 'CONDITIONAL', 'DECLINED'].includes(status) ? now : null,
        },
      })
      const publicEvent = await tx.retailerApplicationEvent.create({
        data: {
          applicationId: application.id, actorId: wholesaler.id,
          eventType: data.action, message: publicMessage, visibility: 'PUBLIC',
        },
        select: { createdAt: true },
      })
      await touchWholesaleConversation(tx, application.id, publicEvent.createdAt, wholesaler.id)
      await restoreWholesaleInboxForApplicationIncoming(tx, application.id, application.retailerId, publicEvent.createdAt)
      if ('internalNote' in data && data.internalNote?.trim()) {
        await tx.retailerApplicationEvent.create({
          data: {
            applicationId: application.id, actorId: wholesaler.id,
            eventType: 'INTERNAL_NOTE', message: data.internalNote.trim(), visibility: 'INTERNAL',
          },
        })
      }
      await tx.notification.create({
        data: {
          userId: application.retailerId,
          type: 'RETAILER_APPLICATION_UPDATE', category: 'SOCIAL',
          priority: status === 'APPROVED' ? 'HIGH' : 'NORMAL',
          title: status === 'APPROVED' ? 'Supplier connection approved'
            : status === 'CONDITIONAL' ? 'Supplier connection approved with conditions'
            : status === 'NEEDS_INFORMATION' ? 'More information requested'
            : status === 'DECLINED' ? 'Retailer application update'
            : 'Application under review',
          body: publicMessage,
          actionUrl: '/#/partnerships', actionLabel: 'View supplier connection',
          dedupeKey: 'retailer-application-update:' + application.id + ':' + now.getTime(),
        },
      })
      return { id: application.id, status }
    })
    return jsonOk({ application: result })
  })
}
