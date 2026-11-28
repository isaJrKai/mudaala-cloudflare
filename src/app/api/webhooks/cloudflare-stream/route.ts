import { jsonOk } from '@/lib/api'
import { db } from '@/lib/db'
import { verifyStreamWebhookSignature, SHOP_VIDEO_MAX_DURATION_SECONDS, mediaPublishingEnabled } from '@/lib/merchant-media'

interface StreamWebhookPayload {
  uid?: unknown
  readyToStream?: unknown
  duration?: unknown
  size?: unknown
  thumbnail?: unknown
  status?: { state?: unknown; pctComplete?: unknown }
  input?: { width?: unknown; height?: unknown }
}

export async function POST(request: Request) {
  const rawBody = await request.text()
  const secret = process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET?.trim()
  if (!secret || !verifyStreamWebhookSignature(rawBody, request.headers.get('Webhook-Signature'), secret)) {
    return jsonOk({ error: 'Invalid webhook signature' }, 401)
  }
  if (!mediaPublishingEnabled()) return jsonOk({ accepted: true, ignored: true }, 202)

  let payload: StreamWebhookPayload
  try {
    payload = JSON.parse(rawBody) as StreamWebhookPayload
  } catch {
    return jsonOk({ error: 'Invalid webhook payload' }, 400)
  }
  if (typeof payload.uid !== 'string' || !/^[a-f0-9]{32}$/i.test(payload.uid)) {
    return jsonOk({ accepted: true, ignored: true }, 202)
  }

  const intent = await db.mediaUploadIntent.findUnique({
    where: { providerUploadId: payload.uid },
    select: { id: true, ownerId: true, status: true, expiresAt: true },
  })
  if (!intent) return jsonOk({ accepted: true, ignored: true }, 202)

  const media = await db.merchantMedia.findFirst({
    where: { ownerId: intent.ownerId, provider: 'CLOUDFLARE_STREAM', providerAssetId: payload.uid },
    select: { id: true, status: true },
  })
  if (!media || media.status !== 'PROCESSING') return jsonOk({ accepted: true, ignored: true }, 202)

  const state = typeof payload.status?.state === 'string' ? payload.status.state : ''
  const duration = typeof payload.duration === 'number' && Number.isFinite(payload.duration) ? payload.duration : null
  const pct = typeof payload.status?.pctComplete === 'string' || typeof payload.status?.pctComplete === 'number'
    ? Number(payload.status.pctComplete)
    : 0
  const ready = payload.readyToStream === true && state === 'ready' && pct >= 100
  const tooLong = duration !== null && duration > SHOP_VIDEO_MAX_DURATION_SECONDS
  const tooLarge = typeof payload.size === 'number' && Number.isFinite(payload.size) && payload.size > 200 * 1024 * 1024

  if (state === 'error' || tooLong || tooLarge) {
    const rejected = await db.$transaction(async (tx) => {
      const result = await tx.merchantMedia.updateMany({
        where: { id: media.id, status: 'PROCESSING' },
        data: { status: 'REJECTED', moderationStatus: 'UNAVAILABLE', durationSeconds: duration === null ? null : Math.ceil(duration), byteSize: typeof payload.size === 'number' && Number.isSafeInteger(payload.size) && payload.size >= 0 ? BigInt(payload.size) : null },
      })
      if (result.count !== 1) return false
      await tx.mediaUploadIntent.update({
        where: { id: intent.id },
        data: { status: 'REJECTED', completedAt: new Date() },
      })
      return true
    })
    return jsonOk({ accepted: true, rejected })
  }

  if (!ready) return jsonOk({ accepted: true, processing: true })

  const thumbnailUrl = typeof payload.thumbnail === 'string' && /^https:\/\//.test(payload.thumbnail)
    ? payload.thumbnail
    : null
  const width = typeof payload.input?.width === 'number' ? payload.input.width : null
  const height = typeof payload.input?.height === 'number' ? payload.input.height : null

  // Encoding completion is NOT moderation approval. Keep the video private
  // and shop-only until a human review workflow explicitly approves it.
  const queuedForReview = await db.$transaction(async (tx) => {
    const result = await tx.merchantMedia.updateMany({
      where: { id: media.id, status: 'PROCESSING' },
      data: {
        status: 'PENDING_REVIEW',
        moderationStatus: 'PENDING',
        durationSeconds: duration === null ? null : Math.ceil(duration),
        byteSize: typeof payload.size === 'number' && Number.isSafeInteger(payload.size) && payload.size >= 0 ? BigInt(payload.size) : null,
        width,
        height,
        thumbnailUrl,
      },
    })
    if (result.count !== 1) return false
    await tx.mediaUploadIntent.update({
      where: { id: intent.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    })
    return true
  })
  return jsonOk({ accepted: true, pendingReview: queuedForReview })
}
