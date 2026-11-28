import { randomUUID } from 'node:crypto'
import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { requireMediaTestAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { canUseMediaFeatures } from '@/lib/merchant-media'
import { z } from 'zod'

const schema = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().max(500).optional() })
interface RouteContext { params: Promise<{ id: string }> }

export async function POST(request: Request, context: RouteContext) {
  return route(async () => {
    const admin = await requireMediaTestAdmin('Only Mudaala administrators can review shop media')
    if (!canUseMediaFeatures(admin.id, true)) throw new ApiError(404, 'This feature is not available')
    const { id } = await context.params
    const input = await parseBody(request, schema)
    const media = await db.merchantMedia.findFirst({
      where: { id, status: 'PENDING_REVIEW', moderationStatus: 'PENDING' },
      select: { id: true, ownerId: true, kind: true, provider: true, providerAssetId: true },
    })
    if (!media) throw new ApiError(404, 'This media item is not awaiting review')

    if (input.decision === 'REJECT') {
      if (media.provider === 'SUPABASE_STORAGE' && media.providerAssetId?.startsWith('pending/')) {
        const storage = chooseStorage()
        if (storage instanceof S3Storage) await storage.discardQuarantineObject(media.providerAssetId).catch(() => undefined)
      }
      await db.merchantMedia.update({
        where: { id },
        data: { status: 'REJECTED', moderationStatus: 'REJECTED', discoveryEligible: false, visibility: 'SHOP_ONLY', publishedAt: null },
      })
      // The asset is private and not playable without a signed token. Delete it
      // from Stream as a best-effort cleanup after the database takedown.
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
      const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
      if (media.provider === 'CLOUDFLARE_STREAM' && accountId && apiToken && media.providerAssetId) {
        await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(media.providerAssetId), {
          method: 'DELETE', headers: { authorization: 'Bearer ' + apiToken }, signal: AbortSignal.timeout(8_000),
        }).catch(() => undefined)
      }
      console.info('[media-review] rejected', { mediaId: id, ownerId: media.ownerId, adminId: admin.id, reason: input.reason || null })
      return jsonOk({ reviewed: true, status: 'REJECTED' })
    }

    // Keep approved test images in the private quarantine bucket. Do not
    // promote them to the public photos bucket while private test mode is used.
    // Public publication requires a separately reviewed private-delivery design.
    const canonicalUrl: string | null = null
    const providerAssetId = media.providerAssetId
    await db.merchantMedia.update({
      where: { id },
      data: { status: 'APPROVED', moderationStatus: 'APPROVED', canonicalUrl, providerAssetId },
    })
    console.info('[media-review] approved', { mediaId: id, ownerId: media.ownerId, adminId: admin.id })
    return jsonOk({ reviewed: true, status: 'APPROVED' })
  })
}
