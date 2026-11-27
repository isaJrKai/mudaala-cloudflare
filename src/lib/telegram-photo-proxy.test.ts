import { describe, expect, it } from 'bun:test'
import { decodeTelegramPhotoProxyToken, isProxyablePhotoKey, telegramPhotoProxyUrl } from './telegram-photo-proxy'

const tokenOf = (url: string) => url.split('/api/telegram/photo/')[1]

describe('Telegram public photo proxy keys', () => {
  it('round-trips public PNG and WebP originals to a JPEG endpoint', () => {
    for (const key of ['photos/12345678-1234567890abcdef.png', 'photos/12345678-1234567890abcdef.webp']) {
      const url = telegramPhotoProxyUrl(key)
      expect(url?.startsWith('https://mudaala.store/api/telegram/photo/')).toBe(true)
      expect(url?.endsWith('.jpg')).toBe(true)
      expect(decodeTelegramPhotoProxyToken(tokenOf(url as string))).toBe(key)
    }
  })

  it('rejects JPEGs, generated thumbnails, quarantine and traversal paths', () => {
    for (const key of [
      'photos/a.jpg',
      'photos/a.thumb.webp',
      'photos/12345678-1234567890abcdef-t.thumb.webp',
      'pending/seller/a.webp',
      'photos/../secret.webp',
      '/photos/a.webp',
      'photos/sub/a.webp',
      'photos/a.webp?x=1',
    ]) {
      expect(isProxyablePhotoKey(key)).toBe(false)
      expect(telegramPhotoProxyUrl(key)).toBeNull()
    }
  })

  it('rejects malformed or non-public-key tokens', () => {
    const forged = Buffer.from('pending/seller/a.webp').toString('base64url') + '.jpg'
    expect(decodeTelegramPhotoProxyToken(forged)).toBeNull()
    expect(decodeTelegramPhotoProxyToken('not-base64!.jpg')).toBeNull()
    expect(decodeTelegramPhotoProxyToken('abcdefghij')).toBeNull()
    expect(decodeTelegramPhotoProxyToken(Buffer.from('photos/a.webp').toString('base64url'))).toBeNull()
    expect(decodeTelegramPhotoProxyToken('cGhvdG9zL2Eud2VicA==.jpg')).toBeNull()
  })
})
