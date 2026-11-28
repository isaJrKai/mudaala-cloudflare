import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hasActiveMediaEntitlement, mediaPublishingEnabled } from '@/lib/merchant-media'
import { z } from 'zod'

const schema = z.object({ visibility: z.enum(['SHOP_ONLY', 'DISCOVERY']) })
interface RouteContext { params: Promise<{ id: string }> }

export async function POST(request: Request, context: RouteContext) {
  return route(async () => {
    if (!mediaPublishingEnabled()) throw new ApiError(503, 'Shop media publishing is not available yet')
    const user = await requireSeller('Sign in to publish your shop media')
    const { id } = await context.params
    const input = await parseBody(request, schema)
    const [profile, entitlement, media] = await Promise.all([
      db.businessProfile.findUnique({ where: { userId: user.id }, select: { verified: true, moderationStatus: true } }),
      db.merchantMediaEntitlement.findUnique({ where: { userId: user.id }, select: { status: true, startsAt: true, endsAt: true } }),
      db.merchantMedia.findFirst({ where: { id, ownerId: user.id, status: 'APPROVED', moderationStatus: 'APPROVED' }, select: { id: true } }),
    ])
    if (!profile || profile.moderationStatus !== 'ACTIVE' || !hasActiveMediaEntitlement({ verified: profile.verified, entitlement })) {
      throw new ApiError(403, 'An active premium verified shop is required to publish media')
    }
    if (!media) throw new ApiError(404, 'Approved shop media was not found')
    await db.merchantMedia.update({
      where: { id: media.id },
      data: {
        status: 'PUBLISHED',
        visibility: input.visibility,
        discoveryEligible: input.visibility === 'DISCOVERY',
        publishedAt: new Date(),
      },
    })
    return jsonOk({ published: true, visibility: input.visibility })
  })
}
