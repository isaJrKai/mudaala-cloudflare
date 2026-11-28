import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const user = await requireSeller('Sign in to view your shop media')
    const media = await db.merchantMedia.findMany({
      where: { ownerId: user.id, scope: 'SHOP', status: { not: 'DELETED' } },
      select: {
        id: true,
        kind: true,
        status: true,
        moderationStatus: true,
        visibility: true,
        caption: true,
        durationSeconds: true,
        width: true,
        height: true,
        createdAt: true,
        publishedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    })
    return jsonOk({ media })
  })
}
