import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { requireMediaTestAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { canUseAdvertisingFeatures } from '@/lib/merchant-media'
import { z } from 'zod'

const schema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) })
interface RouteContext { params: Promise<{ id: string }> }

export async function POST(request: Request, context: RouteContext) {
  return route(async () => {
    const admin = await requireMediaTestAdmin('Only Mudaala administrators can review advertising campaigns')
    if (!canUseAdvertisingFeatures(admin.id, true)) throw new ApiError(404, 'This feature is not available')
    const { id } = await context.params
    const input = await parseBody(request, schema)
    const campaign = await db.adCampaign.findUnique({
      where: { id },
      include: { creatives: { include: { media: true } } },
    })
    if (!campaign || campaign.status !== 'DRAFT' || campaign.creatives.length === 0) {
      throw new ApiError(404, 'Draft advertising campaign was not found')
    }
    const creative = campaign.creatives[0]!
    const mediaValid = creative.media?.kind === 'IMAGE'
      && creative.media.status === 'PUBLISHED'
      && creative.media.moderationStatus === 'APPROVED'
      && creative.media.visibility === 'DISCOVERY'
      && creative.media.discoveryEligible
    if (input.decision === 'APPROVE' && !mediaValid) {
      throw new ApiError(409, 'The campaign image must remain approved and shared before the ad can run')
    }
    const startsAt = campaign.startsAt ?? new Date()
    const status = input.decision === 'REJECT' ? 'REJECTED' : startsAt > new Date() ? 'SCHEDULED' : 'ACTIVE'
    await db.$transaction([
      db.adCreative.update({ where: { id: creative.id }, data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' } }),
      db.adCampaign.update({ where: { id }, data: { status } }),
    ])
    return jsonOk({ reviewed: true, status })
  })
}
