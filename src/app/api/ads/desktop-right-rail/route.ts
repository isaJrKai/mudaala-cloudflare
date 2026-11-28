import { jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'
import { getClientIp } from '@/lib/client-ip'
import { advertisingEnabled, canUseAdvertisingFeatures, mediaTestingModeEnabled } from '@/lib/merchant-media'
import { requireUser } from '@/lib/api'
import { isAdminIdentity } from '@/lib/admin'
import { hit } from '@/lib/rate-limit'

export async function GET(request: Request) {
  return route(async () => {
    if (mediaTestingModeEnabled()) {
      try {
        const user = await requireUser()
        if (!canUseAdvertisingFeatures(user.id, isAdminIdentity(user))) return jsonOk({ ad: null })
      } catch { return jsonOk({ ad: null }) }
    } else if (!advertisingEnabled()) return jsonOk({ ad: null })
    const now = new Date()
    const campaigns = await db.adCampaign.findMany({
      where: {
        status: 'ACTIVE',
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
        advertiser: { is: mediaTestingModeEnabled() ? { suspendedAt: null } : { suspendedAt: null, profile: { is: { verified: true, moderationStatus: 'ACTIVE' } } } },
        creatives: {
          some: {
            placement: 'DESKTOP_RIGHT_RAIL',
            status: 'APPROVED',
            media: { is: { kind: 'IMAGE', status: 'PUBLISHED', moderationStatus: 'APPROVED', visibility: 'DISCOVERY', discoveryEligible: true } },
          },
        },
      },
      select: {
        id: true,
        creatives: {
          where: {
            placement: 'DESKTOP_RIGHT_RAIL',
            status: 'APPROVED',
            media: { is: { kind: 'IMAGE', status: 'PUBLISHED', moderationStatus: 'APPROVED', visibility: 'DISCOVERY', discoveryEligible: true } },
          },
          select: {
            id: true, headline: true, body: true, destinationUrl: true,
            media: { select: { canonicalUrl: true, caption: true } },
          },
          take: 1,
        },
      },
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
      take: 1,
    })
    const campaign = campaigns[0]
    const creative = campaign?.creatives[0]
    if (!campaign || !creative?.media?.canonicalUrl) return jsonOk({ ad: null })

    const ip = getClientIp(request)
    const verdict = await hit('ad-impression:ip:' + ip + ':' + campaign.id, 60, 60 * 60 * 1000)
    if (verdict.ok) {
      const day = now.toISOString().slice(0, 10)
      await db.adDailyStat.upsert({
        where: { campaignId_day: { campaignId: campaign.id, day } },
        create: { campaignId: campaign.id, day, impressions: BigInt(1) },
        update: { impressions: { increment: BigInt(1) } },
      })
    }
    return jsonOk({
      ad: {
        campaignId: campaign.id,
        creativeId: creative.id,
        headline: creative.headline,
        body: creative.body,
        imageUrl: creative.media.canonicalUrl,
        altText: creative.media.caption || creative.headline || 'Sponsored shop promotion',
      },
    })
  })
}
