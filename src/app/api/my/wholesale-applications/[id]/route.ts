import { z } from 'zod'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'

type Context = { params: Promise<{ id: string }> }
const decisionSchema = z.object({
  decision: z.enum(['NEEDS_INFO', 'APPROVE', 'DECLINE']),
  message: z.string().trim().max(1200).optional().default(''),
})

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const wholesaler = await requireSeller()
    const { id } = await context.params
    const data = await parseBody(request, decisionSchema)
    const application = await db.wholesaleApplication.findFirst({
      where: {
        id,
        programme: { wholesalerId: wholesaler.id },
        status: { in: ['PENDING', 'NEEDS_INFO'] },
      },
      select: { id: true, retailerId: true, status: true },
    })
    if (!application) throw new ApiError(404, 'This application is no longer awaiting your review.')
    if ((data.decision === 'NEEDS_INFO' || data.decision === 'DECLINE') && !data.message.trim()) {
      throw new ApiError(400, 'Add a short message so the retailer knows what is needed.')
    }
    const status = data.decision === 'APPROVE' ? 'APPROVED' : data.decision === 'DECLINE' ? 'DECLINED' : 'NEEDS_INFO'
    const updated = await db.wholesaleApplication.update({
      where: { id },
      data: {
        status,
        reviewMessage: data.message || null,
        reviewerId: wholesaler.id,
        reviewedAt: new Date(),
      },
      select: { id: true, status: true, reviewMessage: true, reviewedAt: true },
    })
    await db.notification.create({
      data: {
        userId: application.retailerId,
        type: 'WHOLESALE_APPLICATION_UPDATED',
        category: 'SOCIAL',
        priority: status === 'APPROVED' ? 'HIGH' : 'NORMAL',
        title: status === 'APPROVED' ? 'Your retailer application was approved' : status === 'NEEDS_INFO' ? 'The wholesaler needs more information' : 'Your retailer application was declined',
        body: data.message || 'The wholesaler has reviewed your application.',
        actionUrl: '/#/business',
        actionLabel: 'View application',
        dedupeKey: 'wholesale-application-review:' + application.id + ':' + status + ':' + Date.now(),
      },
    }).catch(() => undefined)
    return jsonOk({ application: updated })
  })
}
