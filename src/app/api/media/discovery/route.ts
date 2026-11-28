import { jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'
import { mediaPublishingEnabled } from '@/lib/merchant-media'

export async function GET() {
  return route(async () => {
    if (!mediaPublishingEnabled()) return jsonOk({ videos: [] })
    const videos = await db.merchantMedia.findMany({
      where: {
        status: 'PUBLISHED',
        moderationStatus: 'APPROVED',
        visibility: 'DISCOVERY',
        discoveryEligible: true,
        owner: { is: { suspendedAt: null, profile: { is: { moderationStatus: 'ACTIVE', retailStorefrontEnabled: true } } } },
      },
      select: {
        id: true,
        kind: true,
        canonicalUrl: true,
        caption: true,
        durationSeconds: true,
        createdAt: true,
        owner: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true, area: true, county: true } } } },
      },
      orderBy: { publishedAt: 'desc' },
      take: 12,
    })
    return jsonOk({
      videos: videos.map((item) => ({
        id: item.id,
        kind: item.kind,
        canonicalUrl: item.canonicalUrl,
        caption: item.caption,
        durationSeconds: item.durationSeconds,
        createdAt: item.createdAt.toISOString(),
        shop: {
          id: item.owner.id,
          name: item.owner.profile?.businessName?.trim() || item.owner.name,
          photoUrl: item.owner.profile?.photoUrl ?? null,
          area: item.owner.profile?.area ?? null,
          county: item.owner.profile?.county ?? null,
        },
      })),
    })
  })
}
