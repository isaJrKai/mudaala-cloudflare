import { randomUUID } from 'node:crypto'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { isAdminIdentity } from '@/lib/admin'
import { hit, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { chooseStorage, LocalDiskStorage, S3Storage } from '@/lib/storage'
import { canUseMediaFeatures, hasActiveMediaEntitlement, isMediaTestAdmin } from '@/lib/merchant-media'

const MAX_BYTES = 8 * 1024 * 1024
const MIME_TO_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in to manage your shop media')
    const testAdmin = isMediaTestAdmin(user.id, isAdminIdentity(user))
    if (!canUseMediaFeatures(user.id, isAdminIdentity(user))) throw new ApiError(404, 'This feature is not available')
    const [profile, entitlement] = await Promise.all([
      db.businessProfile.findUnique({ where: { userId: user.id }, select: { verified: true, moderationStatus: true } }),
      db.merchantMediaEntitlement.findUnique({ where: { userId: user.id }, select: { status: true, startsAt: true, endsAt: true } }),
    ])
    if (!testAdmin && (!profile || profile.moderationStatus !== 'ACTIVE' || !hasActiveMediaEntitlement({ verified: profile.verified, entitlement }))) {
      throw new ApiError(403, 'Shop media publishing is reserved for active premium verified shops')
    }

    const ip = getClientIp(request)
    const [ipVerdict, userVerdict] = await Promise.all([
      hit('media-photo:ip:' + ip, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS),
      hit('media-photo:user:' + user.id, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS),
    ])
    if (!ipVerdict.ok || !userVerdict.ok) throw new ApiError(429, 'Too many photo upload attempts. Please wait before trying again.')

    const payload = await request.json().catch(() => null) as { file?: { size?: number; type?: string }; caption?: string } | null
    const type = payload?.file?.type
    const size = payload?.file?.size
    if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(MIME_TO_EXT, type) || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) {
      throw new ApiError(400, 'Choose a JPEG, PNG or WebP photo up to 8 MB')
    }
    const storage = chooseStorage()
    if (storage instanceof LocalDiskStorage) throw new ApiError(503, 'Shop photo publishing requires secure cloud storage')
    if (!(storage instanceof S3Storage)) throw new ApiError(503, 'Secure photo storage is not configured')

    const id = randomUUID()
    const ext = MIME_TO_EXT[type as keyof typeof MIME_TO_EXT]
    const key = 'pending/' + user.id + '/media-' + id + '.' + ext
    const expiresAt = new Date(Date.now() + 90_000)
    const bucket = process.env.STORAGE_QUARANTINE_BUCKET?.trim() || 'mudaala-photo-quarantine'
    const uploadURL = await storage.createSignedObjectUrl(bucket, key, 'PUT', 90)
    await db.mediaUploadIntent.create({
      data: {
        ownerId: user.id,
        provider: 'SUPABASE_STORAGE',
        providerUploadId: key,
        purpose: 'SHOP_STORY',
        expectedKind: 'IMAGE',
        status: 'CREATED',
        maxBytes: BigInt(MAX_BYTES),
        expiresAt,
      },
    })
    return jsonOk({ key, uploadURL, expiresAt: expiresAt.toISOString(), contentType: type }, 201)
  })
}
