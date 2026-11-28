import { randomUUID } from 'node:crypto'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { isAdminIdentity } from '@/lib/admin'
import { moderateImageUrl } from '@/lib/image-moderation'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { hit, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { canUseMediaFeatures, hasActiveMediaEntitlement, isMediaTestAdmin } from '@/lib/merchant-media'

const MAX_BYTES = 8 * 1024 * 1024
const EXT_TO_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const

function validHeader(bytes: Uint8Array, ext: keyof typeof EXT_TO_MIME): boolean {
  if (ext === 'jpg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (ext === 'png') return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in to finish uploading shop photos')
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
      hit('media-photo-complete:ip:' + ip, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS),
      hit('media-photo-complete:user:' + user.id, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS),
    ])
    if (!ipVerdict.ok || !userVerdict.ok) throw new ApiError(429, 'Too many photo upload attempts. Please wait before trying again.')

    const payload = await request.json().catch(() => null) as { key?: string; caption?: string } | null
    const key = payload?.key
    const prefix = 'pending/' + user.id + '/media-'
    const match = typeof key === 'string' ? /^pending\/.+\/media-([a-f0-9-]{36})\.(jpg|png|webp)$/.exec(key) : null
    if (!key || !match || !key.startsWith(prefix)) throw new ApiError(400, 'This photo upload is not valid for your shop')

    const intent = await db.mediaUploadIntent.findFirst({
      where: { ownerId: user.id, provider: 'SUPABASE_STORAGE', providerUploadId: key, purpose: 'SHOP_STORY', expectedKind: 'IMAGE', status: 'CREATED', expiresAt: { gt: new Date() } },
      select: { id: true, maxBytes: true },
    })
    if (!intent) throw new ApiError(400, 'This photo upload has expired or was already completed')

    const storage = chooseStorage()
    if (!(storage instanceof S3Storage)) throw new ApiError(503, 'Secure photo storage is not configured')
    const ext = match[2] as keyof typeof EXT_TO_MIME
    let meta: { size: number; contentType: string; header: Uint8Array }
    try { meta = await storage.inspectQuarantineObject(key) } catch { throw new ApiError(400, 'The photo upload is incomplete or has expired') }
    if (meta.size < 1 || meta.size > MAX_BYTES || meta.size > Number(intent.maxBytes) || meta.contentType !== EXT_TO_MIME[ext] || !validHeader(meta.header, ext)) {
      await storage.discardQuarantineObject(key).catch(() => undefined)
      throw new ApiError(400, 'The uploaded photo did not pass file checks')
    }
    const readUrl = await storage.createSignedObjectUrl(process.env.STORAGE_QUARANTINE_BUCKET?.trim() || 'mudaala-photo-quarantine', key, 'GET', 60)
    const moderation = await moderateImageUrl(readUrl)
    if (moderation.status !== 'safe') {
      await storage.discardQuarantineObject(key).catch(() => undefined)
      if (moderation.status === 'blocked') throw new ApiError(400, 'This photo is not allowed on Mudaala')
      throw new ApiError(503, 'Photo safety checks are temporarily unavailable')
    }

    const caption = typeof payload.caption === 'string' ? payload.caption.trim().slice(0, 500) : ''
    const mediaId = randomUUID()
    try {
      await db.$transaction([
        db.merchantMedia.create({
          data: {
            id: mediaId,
            ownerId: user.id,
            kind: 'IMAGE',
            scope: 'SHOP',
            status: 'PENDING_REVIEW',
            moderationStatus: 'PENDING',
            visibility: 'SHOP_ONLY',
            caption: caption || null,
            provider: 'SUPABASE_STORAGE',
            providerAssetId: key,
            canonicalUrl: null,
            byteSize: BigInt(meta.size),
          },
        }),
        db.mediaUploadIntent.update({
          where: { id: intent.id },
          data: { status: 'COMPLETED', completedAt: new Date() },
        }),
      ])
    } catch (error) {
      await storage.discardQuarantineObject(key).catch(() => undefined)
      throw error
    }
    return jsonOk({ mediaId, status: 'PENDING_REVIEW' }, 201)
  })
}
