import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { appendPublicRetailerApplicationEvent } from '@/lib/conversation-persistence'
import { hit } from '@/lib/rate-limit'
import { missingRequiredAnswers, retailerApplicationSubmitSchema } from '@/lib/wholesale-partnerships'

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const retailer = await requireUser('Sign in to apply to become a retailer')
    const { id: programmeId } = await context.params
    const limit = await hit('retailer-application:create:' + retailer.id, 10, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have submitted several applications. Try again later.')
    const data = await parseBody(request, retailerApplicationSubmitSchema)

    const profile = await db.businessProfile.findUnique({
      where: { userId: retailer.id },
      select: { businessName: true, phone: true, county: true, area: true, moderationStatus: true, isSeed: true },
    })
    if (!profile || profile.moderationStatus !== 'ACTIVE' || profile.isSeed) {
      throw new ApiError(403, 'Complete your active Mudaala business profile before applying.')
    }

    const programme = await db.wholesaleProgramme.findFirst({
      where: { id: programmeId, status: 'ACTIVE', wholesaler: { profile: { is: { moderationStatus: 'ACTIVE', isSeed: false } } } },
      include: { criteria: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }, products: { where: { isActive: true, OR: [{ listing: { is: { status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } } } }, { supplierCatalogueItem: { is: { isActive: true } } }] }, select: { listingId: true, supplierCatalogueItemId: true } } },
    })
    if (!programme) throw new ApiError(404, 'This supplier is not accepting retailer requests right now.')
    if (programme.wholesalerId === retailer.id) throw new ApiError(400, 'You cannot request a connection with your own business.')

    const allowedCriteria = programme.criteria.filter((item) => item.timing === 'APPLICATION')
    const allowedIds = new Set(allowedCriteria.map((item) => item.id))
    if (data.answers.some((item) => !allowedIds.has(item.criterionId))) {
      throw new ApiError(400, 'Your application contains an answer for a requirement that is no longer active.')
    }
    const missing = missingRequiredAnswers(allowedCriteria, data.answers)
    if (missing.length) throw new ApiError(400, 'Please answer all required retailer requirements.')

    const [existingApplication, existingPartnership] = await Promise.all([
      db.retailerApplication.findFirst({
        where: { programmeId, retailerId: retailer.id, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'] } },
        select: { id: true },
      }),
      // Partnership history is unique for each wholesaler-retailer pair.
      // Block a second application even if an offer is awaiting acceptance or
      // a previous agreement has ended; otherwise the unique partnership key
      // would turn a future approval into an opaque database error.
      db.wholesalePartnership.findFirst({
        where: { programmeId, retailerId: retailer.id },
        select: { id: true, status: true },
      }),
    ])
    if (existingPartnership) throw new ApiError(409, 'You already have a supplier connection with this business. Contact the supplier to discuss changes.')
    if (existingApplication) throw new ApiError(409, 'You already have a request waiting for this supplier.')

    const application = await db.$transaction(async (tx) => {
      const created = await tx.retailerApplication.create({
        data: {
          programmeId, retailerId: retailer.id,
          businessNameSnapshot: profile.businessName,
          businessPhoneSnapshot: profile.phone,
          businessAreaSnapshot: [profile.area, profile.county].filter(Boolean).join(', ') || null,
          answers: data.answers,
          status: 'SUBMITTED',
        },
      })
      const conversation = await tx.conversation.create({
        data: {
          kind: 'WHOLESALE_APPLICATION',
          status: 'OPEN',
          createdById: retailer.id,
          retailerApplicationId: created.id,
        },
        select: { id: true },
      })
      await tx.conversationParticipant.createMany({
        data: [
          { conversationId: conversation.id, userId: retailer.id, role: 'RETAILER' },
          { conversationId: conversation.id, userId: programme.wholesalerId, role: 'WHOLESALER' },
        ],
        skipDuplicates: true,
      })
      const publicEvent = await tx.retailerApplicationEvent.create({
        data: { applicationId: created.id, actorId: retailer.id, eventType: 'SUBMITTED', message: 'Application submitted for review.' },
      })
      await appendPublicRetailerApplicationEvent(tx, publicEvent)
      await tx.notification.create({
        data: {
          userId: programme.wholesalerId, type: 'RETAILER_APPLICATION_RECEIVED',
          category: 'SOCIAL', priority: 'HIGH',
          title: 'New retailer application',
          body: profile.businessName + ' requested to connect with your business.',
          actionUrl: '/#/partnerships', actionLabel: 'Review application',
          dedupeKey: 'retailer-application:' + created.id,
        },
      })
      return { application: created, conversationId: conversation.id }
    })
    return jsonOk({ application: { id: application.application.id, status: application.application.status, submittedAt: application.application.submittedAt }, conversationId: application.conversationId }, 201)
  })
}
