// Picks a listing photo Telegram can actually fetch and render.
//
// Photos sent through the bot and new web uploads are always JPEG, but older web
// listings were saved as WebP (or PNG). Telegram is stricter than browsers:
//   - Inline photo results (InlineQueryResultPhoto) accept JPEG only.
//   - sendPhoto by URL accepts JPEG and PNG reliably; WebP is not dependable.
// A rejected inline result makes Telegram reject the whole answer, so callers
// must only pass URLs in a format their Telegram method supports.

const CANONICAL_ORIGIN = 'https://mudaala.store'

export const INLINE_PHOTO_FORMATS = ['jpg', 'jpeg'] as const
export const CHAT_PHOTO_FORMATS = ['jpg', 'jpeg', 'png'] as const

/**
 * First photo in the listing's JSON photo array that is an absolute public
 * HTTPS URL in one of `formats`, or null. Relative upload paths resolve against
 * the canonical Mudaala origin. Unsupported formats can be converted to JPEG
 * by the callback (used only for Mudaala-owned public storage objects).
 */
export function telegramListingPhotoUrl(
  photosJson: string,
  formats: readonly string[],
  convert?: (absoluteUrl: string) => string | null,
): string | null {
  let photos: unknown
  try { photos = JSON.parse(photosJson) as unknown } catch { return null }
  if (!Array.isArray(photos)) return null
  for (const photo of photos) {
    if (typeof photo !== 'string' || photo.length === 0 || photo.length > 500) continue
    try {
      const url = new URL(photo, CANONICAL_ORIGIN)
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) continue
      if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local')) continue
      const extension = /\.([a-z0-9]+)$/i.exec(url.pathname)?.[1]?.toLowerCase()
      if (extension && formats.includes(extension)) return url.toString()
      const converted = convert?.(url.toString())
      if (converted) return converted
    } catch {
      continue
    }
  }
  return null
}
