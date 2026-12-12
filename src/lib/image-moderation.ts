import { Buffer } from 'node:buffer'

export type SupportedImageType = 'jpg' | 'png' | 'webp'

// Bound inline retries to keep base64 work predictable on Workers.
export const MAX_INLINE_MODERATION_BYTES = 512 * 1024
export type ImageModerationResult =
  | { status: 'safe' }
  | { status: 'blocked'; category: 'sexual' | 'sexual/minors' }
  | { status: 'not_configured' }
  | {
      status: 'unavailable'
      providerStatus?: number
      providerErrorCode?: string
      providerErrorType?: string
      providerErrorParam?: string | null
      providerErrorMessage?: string
      providerRequestId?: string
    }

interface ModerationOptions {
  apiKey?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

interface ModerationResponse {
  error?: {
    code?: unknown
    type?: unknown
    param?: unknown
    message?: unknown
  }
  results?: Array<{
    categories?: Record<string, unknown>
  }>
}

/**
 * Keep provider diagnostics useful while removing capability URLs, data URLs,
 * and long token-like strings before a provider message reaches Worker logs.
 */
async function moderationUnavailable(response: Response): Promise<ImageModerationResult> {
  let providerError: ModerationResponse['error']
  try {
    const payload = await response.json() as ModerationResponse
    providerError = payload.error
  } catch {
    // Some intermediary/provider failures return non-JSON bodies.
  }

  const safeString = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length > 0 && value.length <= 120 ? value : undefined
  const requestId = safeString(response.headers.get('x-request-id'))
  const providerMessage = sanitizeModerationProviderMessage(providerError?.message)

  return {
    status: 'unavailable',
    providerStatus: response.status,
    ...(safeString(providerError?.code) ? { providerErrorCode: safeString(providerError?.code) } : {}),
    ...(safeString(providerError?.type) ? { providerErrorType: safeString(providerError?.type) } : {}),
    ...(providerError?.param === null
      ? { providerErrorParam: null }
      : safeString(providerError?.param)
        ? { providerErrorParam: safeString(providerError?.param) }
        : {}),
    ...(providerMessage ? { providerErrorMessage: providerMessage } : {}),
    ...(requestId ? { providerRequestId: requestId } : {}),
  }
}


/** Redact private image URLs and bearer-like material from provider diagnostics. */
export function sanitizeModerationProviderMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const sanitized = value
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[redacted URL]')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+/gi, '[redacted image data]')
    .replace(/[A-Za-z0-9_-]{96,}/g, '[redacted token]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 240)
  return sanitized || undefined
}

const MIME_TYPES: Record<SupportedImageType, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/**
 * Classify a single uploaded image before it is stored or made public.
 * The moderation provider receives the image bytes as a data URL. No image
 * bytes or provider response are logged. Missing credentials and provider
 * errors are explicit outcomes so production can fail closed.
 */
export async function moderateImageContent(
  bytes: Uint8Array,
  type: SupportedImageType,
  options: ModerationOptions = {},
): Promise<ImageModerationResult> {
  // Production must provide OPENAI_MODERATION_API_KEY as a Worker secret, never a plain-text variable.
  const apiKey = options.apiKey ?? process.env.OPENAI_MODERATION_API_KEY
  if (!apiKey) return { status: 'not_configured' }

  const fetchImpl = options.fetchImpl ?? fetch
  const base64 = Buffer.from(bytes).toString('base64')
  const imageUrl = `data:${MIME_TYPES[type]};base64,${base64}`

  try {
    const response = await fetchImpl('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: [{ type: 'image_url', image_url: { url: imageUrl } }],
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    })

    if (!response.ok) return moderationUnavailable(response)
    const payload = await response.json() as ModerationResponse
    const categories = payload.results?.[0]?.categories
    // Treat a partial category payload as malformed. In particular, never
    // interpret a missing sexual/minors result as a clean image.
    if (!categories || typeof categories.sexual !== 'boolean' || typeof categories['sexual/minors'] !== 'boolean') {
      return { status: 'unavailable' }
    }

    if (categories['sexual/minors'] === true) return { status: 'blocked', category: 'sexual/minors' }
    if (categories.sexual === true) return { status: 'blocked', category: 'sexual' }
    return { status: 'safe' }
  } catch {
    return { status: 'unavailable' }
  }
}


/** Moderate an already-uploaded private object through a short-lived signed URL.
 * This avoids base64-encoding image bytes inside the 10 ms Cloudflare Worker CPU budget.
 */
export async function moderateImageUrl(
  imageUrl: string,
  options: ModerationOptions = {},
): Promise<ImageModerationResult> {
  const apiKey = options.apiKey ?? process.env.OPENAI_MODERATION_API_KEY
  if (!apiKey) return { status: 'not_configured' }
  if (!/^https:\/\//i.test(imageUrl)) return { status: 'unavailable' }
  const fetchImpl = options.fetchImpl ?? fetch
  try {
    const response = await fetchImpl('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: [{ type: 'image_url', image_url: { url: imageUrl } }],
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    })
    if (!response.ok) return moderationUnavailable(response)
    const payload = await response.json() as ModerationResponse
    const categories = payload.results?.[0]?.categories
    if (!categories || typeof categories.sexual !== 'boolean' || typeof categories['sexual/minors'] !== 'boolean') {
      return { status: 'unavailable' }
    }
    if (categories['sexual/minors'] === true) return { status: 'blocked', category: 'sexual/minors' }
    if (categories.sexual === true) return { status: 'blocked', category: 'sexual' }
    return { status: 'safe' }
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Prefer the private HTTPS proxy. Retry as a data URL only for the provider's
 * specific invalid_image_url response and only for small sanitized images.
 */
export async function moderateImageUrlWithFallback(
  imageUrl: string,
  bytes: Uint8Array,
  type: SupportedImageType,
  options: ModerationOptions = {},
): Promise<ImageModerationResult> {
  const result = await moderateImageUrl(imageUrl, options)
  if (
    result.status !== 'unavailable' ||
    result.providerStatus !== 400 ||
    result.providerErrorType !== 'invalid_request_error' ||
    result.providerErrorParam !== 'input' ||
    (result.providerErrorCode !== undefined && result.providerErrorCode !== 'invalid_image_url') ||
    bytes.byteLength > MAX_INLINE_MODERATION_BYTES
  ) {
    return result
  }
  return moderateImageContent(bytes, type, options)
}
