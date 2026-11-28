import { createHmac, timingSafeEqual } from 'node:crypto'

export const SHOP_VIDEO_MAX_DURATION_SECONDS = 30
export const SHOP_VIDEO_MAX_BYTES = 200 * 1024 * 1024
export const SHOP_VIDEO_UPLOAD_TTL_MS = 15 * 60 * 1000

export function mediaPublishingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.MEDIA_PUBLISHING_ENABLED?.trim().toLowerCase() === 'true'
}

export function mediaTestingModeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.MEDIA_TESTING_ENABLED?.trim().toLowerCase() === 'true'
}

/** Private test mode must never turn an approved test asset into public content. */
export function canPublishMedia(env: Record<string, string | undefined> = process.env): boolean {
  return mediaPublishingEnabled(env) && !mediaTestingModeEnabled(env)
}

/**
 * A test identity is explicitly allowlisted by stable database user ID.
 * This grants authority only to the media/advertising test surface, not to
 * general administrator routes. Missing configuration and non-allowlisted
 * identities fail closed.
 */
export function isMediaTestAdmin(
  userId: string,
  isAdmin: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!mediaTestingModeEnabled(env) || !userId) return false
  const allowlist = (env.MEDIA_TEST_ADMIN_USER_IDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  return allowlist.length > 0 && allowlist.includes(userId)
}

/** In test mode, the allowlisted admin is the ONLY account with access. */
export function canUseMediaFeatures(
  userId: string,
  isAdmin: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (mediaTestingModeEnabled(env)) return isMediaTestAdmin(userId, isAdmin, env)
  return mediaPublishingEnabled(env)
}

/** In test mode, ads are private to the allowlisted admin too. */
export function canUseAdvertisingFeatures(
  userId: string,
  isAdmin: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (mediaTestingModeEnabled(env)) return isMediaTestAdmin(userId, isAdmin, env)
  return advertisingEnabled(env)
}

export function hasActiveMediaEntitlement(input: {
  verified: boolean
  entitlement: { status: string; startsAt: Date; endsAt: Date | null } | null
  now?: Date
}): boolean {
  const now = input.now ?? new Date()
  return Boolean(
    input.verified &&
    input.entitlement &&
    input.entitlement.status === 'ACTIVE' &&
    input.entitlement.startsAt.getTime() <= now.getTime() &&
    (!input.entitlement.endsAt || input.entitlement.endsAt.getTime() > now.getTime()),
  )
}

export function verifyStreamWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader || !secret) return false
  const fields = new Map<string, string>()
  for (const part of signatureHeader.split(',')) {
    const separator = part.indexOf('=')
    if (separator <= 0) continue
    fields.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim())
  }
  const timestamp = fields.get('time')
  const signature = fields.get('sig1')
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false
  const parsedTimestamp = Number(timestamp)
  if (!Number.isSafeInteger(parsedTimestamp) || Math.abs(nowSeconds - parsedTimestamp) > toleranceSeconds) return false
  const expected = createHmac('sha256', secret).update(timestamp + '.' + rawBody, 'utf8').digest()
  const supplied = Buffer.from(signature, 'hex')
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

export function isAllowedShopVideoMime(mime: unknown): mime is 'video/mp4' | 'video/webm' | 'video/quicktime' {
  return mime === 'video/mp4' || mime === 'video/webm' || mime === 'video/quicktime'
}

export function advertisingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ADVERTISING_ENABLED?.trim().toLowerCase() === 'true'
}
