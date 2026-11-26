import { describe, expect, it } from 'bun:test'
import { stripImageMetadata } from './image-metadata.ts'

const bytes = (...parts: Uint8Array[]): Uint8Array => {
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}
const text = (value: string) => new TextEncoder().encode(value)
const asText = (value: Uint8Array) => String.fromCharCode(...value)
const jpegSegment = (marker: number, payload: Uint8Array) =>
  bytes(new Uint8Array([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload)
const pngChunk = (name: string, payload: Uint8Array) =>
  bytes(new Uint8Array([
    (payload.length >>> 24) & 0xff, (payload.length >>> 16) & 0xff,
    (payload.length >>> 8) & 0xff, payload.length & 0xff,
  ]), text(name), payload, new Uint8Array([0, 0, 0, 0]))
const webpChunk = (name: string, payload: Uint8Array) =>
  bytes(text(name), new Uint8Array([
    payload.length & 0xff, (payload.length >>> 8) & 0xff,
    (payload.length >>> 16) & 0xff, (payload.length >>> 24) & 0xff,
  ]), payload, payload.length % 2 ? new Uint8Array([0]) : new Uint8Array())

function makeJpeg() {
  return bytes(
    new Uint8Array([0xff, 0xd8]),
    jpegSegment(0xe0, text('JFIF\0')),
    jpegSegment(0xe1, text('Exif\0\0GPS-LOCATION')),
    jpegSegment(0xed, text('Photoshop-IPTC')),
    jpegSegment(0xfe, text('PRIVATE-COMMENT')),
    jpegSegment(0xdb, new Uint8Array([1, 2, 3])),
    new Uint8Array([0xff, 0xda, 0, 3, 0x11, 0x22, 0x33, 0xff, 0xd9]),
  )
}

function makePng() {
  return bytes(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', new Uint8Array(13)),
    pngChunk('eXIf', text('GPS-LOCATION')),
    pngChunk('tEXt', text('Author\0PRIVATE-NAME')),
    pngChunk('tIME', new Uint8Array([1, 2, 3, 4, 5, 6, 7])),
    pngChunk('IDAT', new Uint8Array([9, 8, 7, 6])),
    pngChunk('IEND', new Uint8Array()),
  )
}

function makeWebp() {
  const chunks = bytes(
    webpChunk('VP8X', new Uint8Array([0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    webpChunk('EXIF', text('GPS-LOCATION')),
    webpChunk('XMP ', text('PRIVATE-NAME')),
    webpChunk('VP8 ', new Uint8Array([1, 2, 3, 4])),
  )
  return bytes(
    text('RIFF'),
    new Uint8Array([
      (chunks.length + 4) & 0xff,
      ((chunks.length + 4) >>> 8) & 0xff,
      ((chunks.length + 4) >>> 16) & 0xff,
      ((chunks.length + 4) >>> 24) & 0xff,
    ]),
    text('WEBP'),
    chunks,
  )
}

describe('image metadata sanitization', () => {
  it('removes JPEG EXIF, IPTC and comments while retaining image segments and scan data', () => {
    const source = makeJpeg()
    const clean = stripImageMetadata(source, 'jpg')
    const value = asText(clean)
    expect(value).toContain('JFIF')
    expect(value).toContain('\x11\x22\x33')
    expect(value).not.toContain('Exif')
    expect(value).not.toContain('GPS-LOCATION')
    expect(value).not.toContain('Photoshop-IPTC')
    expect(value).not.toContain('PRIVATE-COMMENT')
  })

  it('removes PNG EXIF and textual/time chunks while retaining image data', () => {
    const source = makePng()
    const clean = stripImageMetadata(source, 'png')
    const value = asText(clean)
    expect(value).toContain('IHDR')
    expect(value).toContain('IDAT')
    expect(value).not.toContain('eXIf')
    expect(value).not.toContain('tEXt')
    expect(value).not.toContain('tIME')
    expect(value).not.toContain('GPS-LOCATION')
    expect(value).not.toContain('PRIVATE-NAME')
  })

  it('removes WebP EXIF/XMP chunks and clears their VP8X flags', () => {
    const source = makeWebp()
    const clean = stripImageMetadata(source, 'webp')
    const value = asText(clean)
    expect(value).toContain('VP8X')
    expect(value).toContain('VP8 ')
    expect(value).not.toContain('EXIF')
    expect(value).not.toContain('XMP ')
    expect(value).not.toContain('GPS-LOCATION')
    expect(value).not.toContain('PRIVATE-NAME')
    expect(clean[20]).toBe(0)
    const riffLength = clean[4]! + clean[5]! * 0x100 + clean[6]! * 0x10000 + clean[7]! * 0x1000000
    expect(riffLength).toBe(clean.length - 8)
  })

  it('fails closed for malformed containers instead of returning uncleaned bytes', () => {
    expect(() => stripImageMetadata(new Uint8Array([0xff, 0xd8, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 'jpg')).toThrow()
    expect(() => stripImageMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), 'png')).toThrow()
    expect(() => stripImageMetadata(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), 'webp')).toThrow()
  })
})
