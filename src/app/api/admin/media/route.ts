import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { mediaPublishingEnabled } from '@/lib/merchant-media'

export async function GET() {
  return route(async () => {
    await requireAdmin('Only Mudaala administrators can review shop media')
    if (!mediaPublishingEnabled()) return jsonOk({ media: [] })
    const media = await db.merchantMedia.findMany({
      where: { status: 'PENDING_REVIEW', moderationStatus: 'PENDING' },
      select: {
        id: true, ownerId: true, kind: true, caption: true, durationSeconds: true,
        thumbnailUrl: true, createdAt: true,
        owner: { select: { name: true, profile: { select: { businessName: true, shopCode: true, verified: true } } } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    })
    return jsonOk({ media })
  })
}
