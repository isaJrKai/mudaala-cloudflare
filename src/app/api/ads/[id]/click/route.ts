import { NextResponse } from 'next/server'
import { ApiError, route } from '@/lib/api'
import { db } from '@/lib/db'
import { advertisingEnabled, canUseAdvertisingFeatures, mediaTestingModeEnabled } from '@/lib/merchant-media'
import { requireUser } from '@/lib/api'
import { isAdminIdentity } from '@/lib/admin'
import { hit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'

interface RouteContext { params: Promise<{ id: string }> }

function safeDestination(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.toString()
  } catch { return null }
}

export async function GET(_request: Request, context: RouteContext) {
  return route(async () => {
    if (mediaTestingModeEnabled()) {
      const user = await requireUser()
      if (!canUseAdvertisingFeatures(user.id, isAdminIdentity(user))) throw new ApiError(404, 'This sponsored promotion is not available')
    } else if (!advertisingEnabled()) throw new ApiError(404, 'This sponsored promotion is not available')
    const { id } = await context.params
    const now = new Date()
    const creative = await db.adCreative.findFirst({
      where: {
        id,
        placement: 'DESKTOP_RIGHT_RAIL',
        status: 'APPROVED',
        campaign: {
          is: {
            status: 'ACTIVE',
            AND: [
              { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
              { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
            ],
            advertiser: { is: mediaTestingModeEnabled() ? { suspendedAt: null } : { suspendedAt: null, profile: { is: { verified: true, moderationStatus: 'ACTIVE' } } } },
          },
        },
        media: { is: { kind: 'IMAGE', status: 'PUBLISHED', moderationStatus: 'APPROVED', visibility: 'DISCOVERY', discoveryEligible: true } },
      },
      select: { id: true, campaignId: true, destinationUrl: true },
    })
    const destination = creative?.destinationUrl ? safeDestination(creative.destinationUrl) : null
    if (!creative || !destination) throw new ApiError(404, 'This sponsored promotion is no longer available')
    const verdict = await hit('ad-click:ip:' + getClientIp(_request) + ':' + creative.id, 30, 60 * 60 * 1000)
    if (verdict.ok) {
      const day = now.toISOString().slice(0, 10)
      await db.adDailyStat.upsert({
      where: { campaignId_day: { campaignId: creative.campaignId, day } },
      create: { campaignId: creative.campaignId, day, clicks: BigInt(1) },
        update: { clicks: { increment: BigInt(1) } },
      })
    }
    return NextResponse.redirect(destination, 302)
  })
}
