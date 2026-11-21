import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { retailerApplicationResponseSchema, missingRequiredAnswers } from '@/lib/wholesale-partnerships'

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const retailer = await requireUser('Sign in to update your retailer application')
    const { id } = await context.params
    const limit = await hit('retailer-application:response:' + retailer.id, 20, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have sent several application updates. Try again later.')
    const data = await parseBody(request, retailerApplicationResponseSchema)
    const application = await db.retailerApplication.findFirst({
      where: { id, retailerId: retailer.id, status: 'NEEDS_INFORMATION' },
      include: { programme: { include: { criteria: { where: { isActive: true } } } } },
    })
    if (!application) throw new ApiError(404, 'This application is not waiting for an information update.')
    const allowedCriteria = application.programme.criteria.filter((item) => item.timing === 'APPLICATION')
    const allowedIds = new Set(allowedCriteria.map((item) => item.id))
    if (data.answers.some((item) => !allowedIds.has(item.criterionId))) {
      throw new ApiError(400, 'Your response includes a requirement that is no longer active.')
    }
    if (missingRequiredAnswers(allowedCriteria, data.answers).length) {
      throw new ApiError(400, 'Please answer all required retailer requirements.')
    }
    const updated = await db.$transaction(async (tx) => {
      const result = await tx.retailerApplication.update({
        where: { id }, data: { answers: data.answers, status: 'SUBMITTED', informationRequest: null },
        select: { id: true, status: true, updatedAt: true },
      })
      await tx.retailerApplicationEvent.create({
        data: { applicationId: id, actorId: retailer.id, eventType: 'INFORMATION_SUBMITTED', message: 'Updated application information submitted.' },
      })
      await tx.notification.create({
        data: {
          userId: application.programme.wholesalerId,
          type: 'RETAILER_APPLICATION_INFORMATION',
          category: 'SOCIAL', priority: 'HIGH',
          title: 'Retailer sent the requested information',
          body: application.businessNameSnapshot + ' updated their application.',
          actionUrl: '/#/partnerships', actionLabel: 'Review application',
          dedupeKey: 'retailer-application-information:' + id + ':' + result.updatedAt.getTime(),
        },
      })
      return result
    })
    return jsonOk({ application: updated })
  })
}
