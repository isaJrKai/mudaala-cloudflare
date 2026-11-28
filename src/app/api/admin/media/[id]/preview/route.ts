import { ApiError, jsonOk, route } from '@/lib/api'
import { requireMediaTestAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { canUseMediaFeatures } from '@/lib/merchant-media'

interface TokenResponse { success?: boolean; result?: { token?: string } }
interface RouteContext { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: RouteContext) {
  return route(async () => {
    const admin = await requireMediaTestAdmin('Only Mudaala administrators can preview pending media')
    if (!canUseMediaFeatures(admin.id, true)) throw new ApiError(404, 'Pending media was not found')
    const { id } = await context.params
    const media = await db.merchantMedia.findFirst({
      where: {
        id,
        OR: [
          { status: 'PENDING_REVIEW', moderationStatus: 'PENDING' },
          { status: 'APPROVED', moderationStatus: 'APPROVED' },
        ],
      },
      select: { kind: true, provider: true, providerAssetId: true },
    })
    if (!media || !media.providerAssetId) throw new ApiError(404, 'Pending media was not found')

    if (media.provider === 'SUPABASE_STORAGE' && media.kind === 'IMAGE' && media.providerAssetId.startsWith('pending/')) {
      const storage = chooseStorage()
      if (!(storage instanceof S3Storage)) throw new ApiError(503, 'Secure photo storage is unavailable')
      const previewUrl = await storage.createSignedObjectUrl(
        process.env.STORAGE_QUARANTINE_BUCKET?.trim() || 'mudaala-photo-quarantine',
        media.providerAssetId,
        'GET',
        60,
      )
      return jsonOk({ kind: 'IMAGE', previewUrl, expiresInSeconds: 60 })
    }

    if (media.provider === 'CLOUDFLARE_STREAM' && media.kind === 'VIDEO') {
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
      const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim()
      const customerCode = process.env.CLOUDFLARE_STREAM_CUSTOMER_CODE?.trim()
      if (!accountId || !apiToken || !customerCode) throw new ApiError(503, 'Video preview is not configured yet')
      const response = await fetch(
        'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/' + encodeURIComponent(media.providerAssetId) + '/token',
        { method: 'POST', headers: { authorization: 'Bearer ' + apiToken, 'content-type': 'application/json' }, body: JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 300 }), signal: AbortSignal.timeout(8_000) },
      ).catch(() => null)
      if (!response?.ok) throw new ApiError(502, 'Video preview is temporarily unavailable')
      const payload = await response.json().catch(() => null) as TokenResponse | null
      const token = payload?.success ? payload.result?.token : null
      if (!token || !/^[A-Za-z0-9._-]+$/.test(token)) throw new ApiError(502, 'Video preview is temporarily unavailable')
      return jsonOk({ kind: 'VIDEO', previewUrl: 'https://customer-' + customerCode + '.cloudflarestream.com/' + token + '/iframe', expiresInSeconds: 300 })
    }

    throw new ApiError(409, 'This media item is not ready for preview')
  })
}
