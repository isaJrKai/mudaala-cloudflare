import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { z } from 'zod'

const schema = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().max(500).optional() })
interface RouteContext { params: Promise<{ id: string }> }

export async function POST(request: Request, context: RouteContext) {
  return route(async () => {
    const admin = await requireAdmin('Only Mudaala administrators can review shop media')
    const { id } = await context.params
    const input = await parseBody(request, schema)
    const media = await db.merchantMedia.findFirst({
      where: { id, status: 'PENDING_REVIEW', moderationStatus: 'PENDING' },
      select: { id: true, ownerId: true, providerAssetId: true },
    })
    if (!media) throw new ApiError(404, 'This media item is not awaiting review')

    if (input.decision === 'REJECT') {
      await db.merchantMedia.update({
        where: { id },
        data: { status: 'REJECTED', moderationStatus: 'REJECTED', discoveryEligible: false, visibility: 'SHOP_ONLY', publishedAt: null },
      })
      // The asset is private and not playable without a signed token. Delete it
      // from Stream as a best-effort cleanup after the database takedown.
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
      const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
      if (accountId && apiToken && media.providerAssetId) {
        await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(media.providerAssetId), {
          method: 'DELETE', headers: { authorization: 'Bearer ' + apiToken }, signal: AbortSignal.timeout(8_000),
        }).catch(() => undefined)
      }
      console.info('[media-review] rejected', { mediaId: id, ownerId: media.ownerId, adminId: admin.id, reason: input.reason || null })
      return jsonOk({ reviewed: true, status: 'REJECTED' })
    }

    await db.merchantMedia.update({
      where: { id },
      data: { status: 'APPROVED', moderationStatus: 'APPROVED' },
    })
    console.info('[media-review] approved', { mediaId: id, ownerId: media.ownerId, adminId: admin.id })
    return jsonOk({ reviewed: true, status: 'APPROVED' })
  })
}
