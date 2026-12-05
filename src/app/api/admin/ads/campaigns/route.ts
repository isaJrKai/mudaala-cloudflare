import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { requireMediaTestAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { canUseAdvertisingFeatures, mediaTestingModeEnabled } from '@/lib/merchant-media'
import { z } from 'zod'

const schema = z.object({
  advertiserId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  objective: z.enum(['AWARENESS', 'SHOP_VISITS', 'PRODUCT_CLICKS']).default('AWARENESS'),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  mediaId: z.string().min(1),
  headline: z.string().trim().max(90).optional(),
  body: z.string().trim().max(240).optional(),
  destinationUrl: z.string().url().max(2048),
}).superRefine((value, context) => {
  if (value.startsAt && value.endsAt && new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) {
    context.addIssue({ code: 'custom', path: ['endsAt'], message: 'Campaign end must be after its start' })
  }
})

function safeDestination(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.toString()
  } catch { return null }
}


export async function GET() {
  return route(async () => {
    const admin = await requireMediaTestAdmin('Only Mudaala administrators can manage advertising campaigns')
    if (!canUseAdvertisingFeatures(admin.id, true)) return jsonOk({ campaigns: [], media: [], advertiserId: null })
    const privateTestMode = mediaTestingModeEnabled()
    const [campaigns, media] = await Promise.all([
      db.adCampaign.findMany({
        where: privateTestMode ? { advertiserId: admin.id } : {},
        select: {
          id: true, advertiserId: true, name: true, status: true, objective: true,
          startsAt: true, endsAt: true, createdAt: true,
          creatives: { select: { id: true, status: true, headline: true, body: true, placement: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      db.merchantMedia.findMany({
        where: {
          ...(privateTestMode ? { ownerId: admin.id } : {}),
          kind: 'IMAGE', status: 'PUBLISHED', moderationStatus: 'APPROVED',
          visibility: 'DISCOVERY', discoveryEligible: true, canonicalUrl: { not: null },
        },
        select: { id: true, caption: true, canonicalUrl: true, ownerId: true },
        orderBy: { publishedAt: 'desc' },
        take: 100,
      }),
    ])
    return jsonOk({
      campaigns,
      media,
      advertiserId: privateTestMode ? admin.id : null,
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const admin = await requireMediaTestAdmin('Only Mudaala administrators can create advertising campaigns')
    if (!canUseAdvertisingFeatures(admin.id, true)) throw new ApiError(404, 'This feature is not available')
    const input = await parseBody(request, schema)
    const destinationUrl = safeDestination(input.destinationUrl)
    if (!destinationUrl) throw new ApiError(400, 'Ad destinations must be valid HTTPS links')

    const privateTestMode = mediaTestingModeEnabled()
    if (privateTestMode && input.advertiserId !== admin.id) throw new ApiError(403, 'Private test campaigns must belong to the designated test administrator')
    const [advertiser, media] = await Promise.all([
      db.user.findUnique({
        where: { id: input.advertiserId },
        select: { suspendedAt: true, profile: { select: { verified: true, moderationStatus: true } } },
      }),
      db.merchantMedia.findFirst({
        where: {
          id: input.mediaId,
          ownerId: input.advertiserId,
          kind: 'IMAGE',
          status: 'PUBLISHED',
          moderationStatus: 'APPROVED',
          visibility: 'DISCOVERY',
          discoveryEligible: true,
        },
        select: { id: true },
      }),
    ])
    if (!advertiser || advertiser.suspendedAt || (!privateTestMode && (!advertiser.profile || !advertiser.profile.verified || advertiser.profile.moderationStatus !== 'ACTIVE'))) {
      throw new ApiError(403, 'Advertising is reserved for active verified shops')
    }
    if (!media) throw new ApiError(400, 'Choose an approved shared-discovery shop image owned by this advertiser')

    const campaign = await db.adCampaign.create({
      data: {
        advertiserId: input.advertiserId,
        name: input.name,
        objective: input.objective,
        status: 'DRAFT',
        startsAt: input.startsAt ? new Date(input.startsAt) : new Date(),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        creatives: {
          create: {
            mediaId: media.id,
            placement: 'DESKTOP_RIGHT_RAIL',
            headline: input.headline || null,
            body: input.body || null,
            destinationUrl,
            status: 'DRAFT',
          },
        },
      },
      select: { id: true, status: true, name: true },
    })
    return jsonOk({ campaign }, 201)
  })
}
