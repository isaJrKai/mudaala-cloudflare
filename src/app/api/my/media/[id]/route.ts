import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { isAdminIdentity } from '@/lib/admin'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { canUseMediaFeatures, isMediaTestAdmin } from '@/lib/merchant-media'

interface RouteContext { params: Promise<{ id: string }> }

export async function DELETE(_request: Request, context: RouteContext) {
  return route(async () => {
    const user = await requireSeller('Sign in to manage your shop media')
    if (!canUseMediaFeatures(user.id, isAdminIdentity(user))) throw new ApiError(404, 'This feature is not available')
    const { id } = await context.params
    const media = await db.merchantMedia.findFirst({
      where: { id, ownerId: user.id, scope: 'SHOP', status: { not: 'DELETED' } },
      select: { id: true, provider: true, providerAssetId: true, canonicalUrl: true },
    })
    if (!media) throw new ApiError(404, 'Shop media was not found')

    if (media.provider === 'SUPABASE_STORAGE' && (media.canonicalUrl || media.providerAssetId?.startsWith('pending/'))) {
      const storage = chooseStorage()
      if (!(storage instanceof S3Storage)) throw new ApiError(503, 'Photo storage is unavailable. The media has not been deleted.')
      if (media.canonicalUrl) {
        await storage.remove(media.canonicalUrl).catch(() => { throw new ApiError(502, 'The photo could not be deleted from storage. Please try again.') })
      } else if (media.providerAssetId) {
        await storage.discardQuarantineObject(media.providerAssetId).catch(() => { throw new ApiError(502, 'The pending photo could not be deleted from storage. Please try again.') })
      }
    }
    if (media.provider === 'CLOUDFLARE_STREAM' && media.providerAssetId) {
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
      const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
      if (!accountId || !apiToken) throw new ApiError(503, 'Video storage is unavailable. The media has not been deleted.')
      const response = await fetch(
        'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(media.providerAssetId),
        { method: 'DELETE', headers: { authorization: 'Bearer ' + apiToken }, signal: AbortSignal.timeout(10_000) },
      ).catch(() => null)
      if (!response?.ok && response?.status !== 404) throw new ApiError(502, 'The video could not be deleted from storage. Please try again.')
    }

    await db.merchantMedia.update({
      where: { id: media.id },
      data: { status: 'DELETED', moderationStatus: 'UNAVAILABLE', visibility: 'SHOP_ONLY', discoveryEligible: false, publishedAt: null },
    })
    await db.mediaUploadIntent.updateMany({
      where: { ownerId: user.id, providerUploadId: media.providerAssetId ?? '', status: { not: 'EXPIRED' } },
      data: { status: 'EXPIRED' },
    })
    return jsonOk({ deleted: true })
  })
}
