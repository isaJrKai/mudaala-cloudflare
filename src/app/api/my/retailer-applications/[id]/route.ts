import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { touchWholesaleConversation } from '@/lib/wholesale-conversations'
import { restoreWholesaleInboxForApplicationIncoming } from '@/lib/conversation-inbox-state'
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
      where: { id, retailerId: retailer.id, status: { in: ['NEEDS_INFORMATION', 'APPROVED', 'CONDITIONAL'] } },
      include: { programme: { include: { criteria: { where: { isActive: true } } } }, partnership: true },
    })
    if (!application) throw new ApiError(404, 'This application is not eligible for an update.')
    const isInformationRequest = application.status === 'NEEDS_INFORMATION'
    if (!isInformationRequest && (!application.partnership || !['ACTIVE', 'CONDITIONAL'].includes(application.partnership.status))) {
      throw new ApiError(409, 'Wholesale access is not active for this partnership.')
    }
    const timing = isInformationRequest ? 'APPLICATION' : 'BEFORE_FIRST_ORDER'
    const savedTerms = application.partnership?.termsSnapshot
    const savedRequirements = savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms) && 'requirements' in savedTerms && Array.isArray(savedTerms.requirements)
      ? savedTerms.requirements
      : []
    const agreedCriteria = savedRequirements
      .filter((item): item is { id: string; title: string; description: string; importance: string; timing: string; evidenceType: string } =>
        typeof item === 'object' && item !== null &&
        'id' in item && typeof item.id === 'string' &&
        'title' in item && typeof item.title === 'string' &&
        'description' in item && typeof item.description === 'string' &&
        'importance' in item && typeof item.importance === 'string' &&
        'timing' in item && typeof item.timing === 'string' &&
        'evidenceType' in item && typeof item.evidenceType === 'string')
      .map((item) => ({ ...item, isActive: true }))
    const allowedCriteria = (isInformationRequest ? application.programme.criteria : agreedCriteria)
      .filter((item) => item.timing === timing)
    const allowedIds = new Set(allowedCriteria.map((item) => item.id))
    if (data.answers.some((item) => !allowedIds.has(item.criterionId))) {
      throw new ApiError(400, 'Your response includes a requirement that is not open for this step.')
    }
    if (missingRequiredAnswers(allowedCriteria, data.answers, timing).length) {
      throw new ApiError(400, 'Please answer all required retailer requirements.')
    }
    const existingAnswers = Array.isArray(application.answers)
      ? application.answers.filter((item): item is { criterionId: string; response: string } =>
          typeof item === 'object' && item !== null &&
          'criterionId' in item && typeof item.criterionId === 'string' &&
          'response' in item && typeof item.response === 'string')
      : []
    const mergedAnswers = new Map(existingAnswers.map((item) => [item.criterionId, item]))
    for (const answer of data.answers) mergedAnswers.set(answer.criterionId, answer)
    const updated = await db.$transaction(async (tx) => {
      const result = await tx.retailerApplication.update({
        where: { id, retailerId: retailer.id },
        data: isInformationRequest
          ? { answers: [...mergedAnswers.values()], status: 'SUBMITTED', informationRequest: null }
          : { answers: [...mergedAnswers.values()] },
        select: { id: true, status: true, updatedAt: true },
      })
      const eventType = isInformationRequest ? 'INFORMATION_SUBMITTED' : 'PRE_ORDER_REQUIREMENTS_COMPLETED'
      const publicEvent = await tx.retailerApplicationEvent.create({
        data: {
          applicationId: id, actorId: retailer.id, eventType,
          message: isInformationRequest ? 'Updated application information submitted.' : 'Pre-order retailer requirements submitted.',
        },
        select: { createdAt: true },
      })
      await touchWholesaleConversation(tx, id, publicEvent.createdAt, retailer.id)
      await restoreWholesaleInboxForApplicationIncoming(tx, id, application.programme.wholesalerId, publicEvent.createdAt)
      await tx.notification.create({
        data: {
          userId: application.programme.wholesalerId,
          type: isInformationRequest ? 'RETAILER_APPLICATION_INFORMATION' : 'RETAILER_PRE_ORDER_REQUIREMENTS',
          category: 'SOCIAL', priority: 'HIGH',
          title: isInformationRequest ? 'Retailer sent the requested information' : 'Retailer completed pre-order requirements',
          body: application.businessNameSnapshot + (isInformationRequest ? ' updated their application.' : ' submitted pre-order requirements.'),
          actionUrl: '/#/partnerships', actionLabel: 'Review partnership',
          dedupeKey: 'retailer-application-information:' + id + ':' + result.updatedAt.getTime(),
        },
      })
      return result
    })
    return jsonOk({ application: updated })
  })
}
