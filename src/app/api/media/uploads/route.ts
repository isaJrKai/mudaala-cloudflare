import { randomUUID } from 'node:crypto'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { isAdminIdentity } from '@/lib/admin'
import { hit, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import {
  hasActiveMediaEntitlement,
  isAllowedShopVideoMime,
  canUseMediaFeatures,
  isMediaTestAdmin,
  SHOP_VIDEO_MAX_BYTES,
  SHOP_VIDEO_MAX_DURATION_SECONDS,
  SHOP_VIDEO_UPLOAD_TTL_MS,
} from '@/lib/merchant-media'

interface StreamDirectUploadResponse {
  success?: boolean
  result?: { uid?: string; uploadURL?: string }
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in to manage your shop media')
    const testAdmin = isMediaTestAdmin(user.id, isAdminIdentity(user))
    if (!canUseMediaFeatures(user.id, isAdminIdentity(user))) throw new ApiError(404, 'This feature is not available')

    const profile = await db.businessProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, verified: true, moderationStatus: true },
    })
    const entitlement = await db.merchantMediaEntitlement.findUnique({
      where: { userId: user.id },
      select: { status: true, startsAt: true, endsAt: true },
    })
    if (!testAdmin && (!profile || profile.moderationStatus !== 'ACTIVE' || !hasActiveMediaEntitlement({ verified: profile.verified, entitlement }))) {
      throw new ApiError(403, 'Shop media publishing is reserved for active premium verified shops')
    }

    const ip = getClientIp(request)
    const ipVerdict = await hit('media-upload:ip:' + ip, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS)
    const userVerdict = await hit('media-upload:user:' + user.id, 10, UPLOAD_WINDOW_MS)
    if (!ipVerdict.ok || !userVerdict.ok) throw new ApiError(429, 'Too many video upload attempts. Please wait before trying again.')

    const payload = await request.json().catch(() => null) as {
      file?: { size?: number; type?: string }
      caption?: string
      visibility?: string
    } | null
    const fileSize = payload?.file?.size
    if (typeof fileSize !== 'number' || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > SHOP_VIDEO_MAX_BYTES) {
      throw new ApiError(413, 'Choose a video up to 200 MB')
    }
    if (!isAllowedShopVideoMime(payload?.file?.type)) {
      throw new ApiError(400, 'Choose an MP4, WebM or QuickTime video')
    }
    const caption = typeof payload?.caption === 'string' ? payload.caption.trim().slice(0, 500) : ''
    // The first release only supports shop-owned stories. Discovery distribution
    // is a separate explicit review decision after the shop-only experience.
    const visibility = 'SHOP_ONLY'
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
    const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
    if (!accountId || !apiToken) throw new ApiError(503, 'Video storage is not configured yet')

    const intentId = randomUUID()
    const expiresAt = new Date(Date.now() + SHOP_VIDEO_UPLOAD_TTL_MS)
    const providerResponse = await fetch(
      'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/direct_upload',
      {
        method: 'POST',
        headers: { authorization: 'Bearer ' + apiToken, 'content-type': 'application/json' },
        body: JSON.stringify({
          maxDurationSeconds: SHOP_VIDEO_MAX_DURATION_SECONDS,
          expiry: expiresAt.toISOString(),
          requireSignedURLs: true,
          allowedOrigins: ['mudaala.store', 'www.mudaala.store'],
          creator: user.id.slice(0, 64),
          meta: { intentId, purpose: 'SHOP_STORY' },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    ).catch(() => null)
    if (!providerResponse?.ok) throw new ApiError(502, 'Video upload could not be prepared. Please try again.')
    const providerPayload = await providerResponse.json().catch(() => null) as StreamDirectUploadResponse | null
    const uid = providerPayload?.result?.uid
    const uploadURL = providerPayload?.result?.uploadURL
    if (!providerPayload?.success || !uid || !uploadURL || !/^https:\/\/upload\.videodelivery\.net\//.test(uploadURL)) {
      throw new ApiError(502, 'Video storage returned an invalid upload session')
    }

    try {
      await db.$transaction([
        db.mediaUploadIntent.create({
          data: {
            id: intentId,
            ownerId: user.id,
            provider: 'CLOUDFLARE_STREAM',
            providerUploadId: uid,
            purpose: 'SHOP_STORY',
            expectedKind: 'VIDEO',
            status: 'CREATED',
            maxBytes: BigInt(SHOP_VIDEO_MAX_BYTES),
            maxDurationSeconds: SHOP_VIDEO_MAX_DURATION_SECONDS,
            expiresAt,
          },
        }),
        db.merchantMedia.create({
          data: {
            ownerId: user.id,
            kind: 'VIDEO',
            scope: 'SHOP',
            status: 'PROCESSING',
            moderationStatus: 'PENDING',
            visibility,
            caption: caption || null,
            provider: 'CLOUDFLARE_STREAM',
            providerAssetId: uid,
            discoveryEligible: false,
          },
        }),
      ])
    } catch (error) {
      // A database failure must not leave an untracked provider upload asset.
      await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(uid), {
        method: 'DELETE',
        headers: { authorization: 'Bearer ' + apiToken },
        signal: AbortSignal.timeout(5_000),
      }).catch(() => undefined)
      throw error
    }

    return jsonOk({
      intentId,
      uploadURL,
      expiresAt: expiresAt.toISOString(),
      maxDurationSeconds: SHOP_VIDEO_MAX_DURATION_SECONDS,
      maxBytes: SHOP_VIDEO_MAX_BYTES,
      mediaStatus: 'PROCESSING',
      visibility: 'SHOP_ONLY',
    }, 201)
  })
}
