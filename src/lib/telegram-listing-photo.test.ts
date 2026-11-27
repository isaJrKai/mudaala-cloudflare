import { describe, expect, it } from 'bun:test'
import { CHAT_PHOTO_FORMATS, INLINE_PHOTO_FORMATS, telegramListingPhotoUrl } from './telegram-listing-photo'

const photos = (...items: unknown[]) => JSON.stringify(items)

describe('telegramListingPhotoUrl', () => {
  it('resolves relative upload paths against the canonical origin', () => {
    expect(telegramListingPhotoUrl(photos('/uploads/a.jpg'), INLINE_PHOTO_FORMATS)).toBe('https://mudaala.store/uploads/a.jpg')
  })

  it('accepts JPEG only for inline results', () => {
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/a.png'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/a.webp'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/a.JPEG'), INLINE_PHOTO_FORMATS)).toBe('https://cdn.example.com/a.JPEG')
  })

  it('accepts PNG for chat photos but still rejects WebP', () => {
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/a.png'), CHAT_PHOTO_FORMATS)).toBe('https://cdn.example.com/a.png')
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/a.webp'), CHAT_PHOTO_FORMATS)).toBeNull()
  })

  it('skips an unusable first photo and uses the next supported one', () => {
    expect(telegramListingPhotoUrl(photos('/p/a.webp', '/p/b.jpg'), INLINE_PHOTO_FORMATS)).toBe('https://mudaala.store/p/b.jpg')
  })

  it('rejects unsafe, malformed or missing photos', () => {
    expect(telegramListingPhotoUrl(photos('http://cdn.example.com/a.jpg'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos('https://user:pw@cdn.example.com/a.jpg'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos('https://localhost/a.jpg'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos('https://cdn.example.com/noextension'), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl(photos(42, '', null), INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl('[]', INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl('not json', INLINE_PHOTO_FORMATS)).toBeNull()
    expect(telegramListingPhotoUrl('{"a":1}', INLINE_PHOTO_FORMATS)).toBeNull()
  })
})

describe('telegramListingPhotoUrl with a converter', () => {
  const convert = (url: string) => url.endsWith('.webp') || url.endsWith('.png')
    ? 'https://mudaala.store/api/telegram/photo/ZW5jb2RlZC1wdWJsaWMta2V5.jpg'
    : null

  it('routes unsupported image formats through the JPEG proxy', () => {
    expect(telegramListingPhotoUrl(photos('https://media.example.com/photos/a.webp'), INLINE_PHOTO_FORMATS, convert))
      .toBe('https://mudaala.store/api/telegram/photo/ZW5jb2RlZC1wdWJsaWMta2V5.jpg')
    expect(telegramListingPhotoUrl(photos('https://media.example.com/photos/a.png'), INLINE_PHOTO_FORMATS, convert))
      .toBe('https://mudaala.store/api/telegram/photo/ZW5jb2RlZC1wdWJsaWMta2V5.jpg')
  })

  it('prefers a directly supported JPEG and skips unsupported formats without a converter', () => {
    expect(telegramListingPhotoUrl(photos('https://media.example.com/photos/a.webp', 'https://media.example.com/photos/b.jpg'), INLINE_PHOTO_FORMATS, () => null))
      .toBe('https://media.example.com/photos/b.jpg')
    expect(telegramListingPhotoUrl(photos('https://media.example.com/photos/a.gif'), INLINE_PHOTO_FORMATS, convert)).toBeNull()
  })
})
