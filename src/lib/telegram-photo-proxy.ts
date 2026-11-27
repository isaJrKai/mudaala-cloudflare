import { Buffer } from 'node:buffer'

// Telegram only renders JPEG for inline photo results, and WebP is unreliable
// for photo messages. Older Mudaala uploads are public storage objects, so the
// token is a constrained object-key pointer, never an arbitrary URL or bucket.
const PROXY_ORIGIN = 'https://mudaala.store'
const KEY_PATTERN = /^photos\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(?:webp|png)$/

export function isProxyablePhotoKey(key: string): boolean {
  return KEY_PATTERN.test(key) && !key.includes('..') && !key.endsWith('.thumb.webp')
}

export function telegramPhotoProxyUrl(key: string): string | null {
  if (!isProxyablePhotoKey(key)) return null
  return PROXY_ORIGIN + '/api/telegram/photo/' + Buffer.from(key, 'utf8').toString('base64url') + '.jpg'
}

export function decodeTelegramPhotoProxyToken(token: string): string | null {
  const match = /^([A-Za-z0-9_-]{8,300})\.jpg$/.exec(token)
  if (!match) return null
  const key = Buffer.from(match[1], 'base64url').toString('utf8')
  if (Buffer.from(key, 'utf8').toString('base64url') !== match[1]) return null
  return isProxyablePhotoKey(key) ? key : null
}
