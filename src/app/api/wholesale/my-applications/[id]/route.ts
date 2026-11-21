import { z } from 'zod'
import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'

type Context = { params: Promise<{ id: string }> }
const responseSchema = z.object({
  answers: z.record(z.string().max(80), z.string().trim().max(500)),
  applicantMessage: z.string().trim().max(1200).optional().default(''),
})

export async function PATCH(request: Request, context: Context) {
  return route(async () => {
    const retailer = await requireUser('Sign in to update your retailer application')
    const { id } = await context.params
    const data = await parseBody(request, responseSchema)
    const application = await db.wholesaleApplication.findFirst({
      where: { id, retailerId: retailer.id, status: 'NEEDS_INFO', programme: { status: 'PUBLISHED' } },
      include: { programme: { select: { requirements: true, wholesalerId: true } } },
    })
    if (!application) throw new ApiError(404, 'There is no retailer application awaiting more information.')
    const requirements = Array.isArray(application.programme.requirements) ? application.programme.requirements as Array<{ id: string; kind: string }> : []
    const missing = requirements.filter((item) => item.kind === 'REQUIRED' && !String(data.answers[item.id] ?? '').trim())
    if (missing.length) throw new ApiError(400, 'Answer all required retailer questions before resubmitting.', Object.fromEntries(missing.map((item) => [item.id, 'This answer is required.'])))
    const updated = await db.wholesaleApplication.update({
      where: { id },
      data: { answers: data.answers, applicantMessage: data.applicantMessage || null, status: 'PENDING', reviewMessage: null, reviewerId: null, reviewedAt: null },
      select: { id: true, status: true, updatedAt: true },
    })
    await db.notification.create({
      data: {
        userId: application.programme.wholesalerId,
        type: 'WHOLESALE_RETAILER_APPLICATION_UPDATED',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: 'A retailer updated their application',
        body: retailer.name + ' has responded to your request for more information.',
        actionUrl: '/#/partnerships',
        actionLabel: 'Review application',
        dedupeKey: 'wholesale-application-resubmitted:' + id + ':' + updated.updatedAt.toISOString(),
      },
    }).catch(() => undefined)
    return jsonOk({ application: updated, message: 'Your updated application has been sent.' })
  })
}
