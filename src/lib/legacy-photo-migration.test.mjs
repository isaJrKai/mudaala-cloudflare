import { describe, expect, it } from 'bun:test'
import { prepareLegacyPhoto, rewriteMigratedUploadUrl } from './legacy-photo-migration.ts'

const bytes = (...parts) => {
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(length)
  let offset = 0
  for (const part of parts) { output.set(part, offset); offset += part.length }
  return output
}
const text = value => new TextEncoder().encode(value)
const asText = value => String.fromCharCode(...value)
const jpegSegment = (marker, payload) => bytes(new Uint8Array([0xff,marker,(payload.length+2)>>8,(payload.length+2)&0xff]),payload)
const pngChunk = (name,payload) => bytes(new Uint8Array([(payload.length>>>24)&255,(payload.length>>>16)&255,(payload.length>>>8)&255,payload.length&255]),text(name),payload,new Uint8Array([0,0,0,0]))
const webpChunk = (name,payload) => bytes(text(name),new Uint8Array([payload.length&255,(payload.length>>>8)&255,(payload.length>>>16)&255,(payload.length>>>24)&255]),payload,payload.length%2?new Uint8Array([0]):new Uint8Array())
const jpeg=()=>bytes(new Uint8Array([0xff,0xd8]),jpegSegment(0xe1,text('Exif\\0\\0GPS-LOCATION')),jpegSegment(0xdb,new Uint8Array([1,2,3])),new Uint8Array([0xff,0xda,0,3,0x11,0x22,0x33,0xff,0xd9]))
const png=()=>bytes(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),pngChunk('IHDR',new Uint8Array(13)),pngChunk('eXIf',text('GPS-LOCATION')),pngChunk('IDAT',new Uint8Array([9,8,7])),pngChunk('IEND',new Uint8Array()))
const webp=()=>{const chunks=bytes(webpChunk('VP8X',new Uint8Array([0x0c,0,0,0,0,0,0,0,0,0])),webpChunk('EXIF',text('GPS-LOCATION')),webpChunk('VP8 ',new Uint8Array([1,2,3])));return bytes(text('RIFF'),new Uint8Array([(chunks.length+4)&255,((chunks.length+4)>>>8)&255,((chunks.length+4)>>>16)&255,((chunks.length+4)>>>24)&255]),text('WEBP'),chunks)}

describe('legacy photo migration safety', () => {
  it('strips metadata from supported images before the public bucket copy', () => {
    for (const [name,source,mime] of [['seller.jpg',jpeg(),'image/jpeg'],['seller.PNG',png(),'image/png'],['seller.webp',webp(),'image/webp']]) {
      const prepared=prepareLegacyPhoto(name,source)
      expect(prepared?.contentType).toBe(mime)
      expect(asText(prepared?.data??new Uint8Array())).not.toContain('GPS-LOCATION')
    }
  })
  it('rejects unsupported names and fails closed on malformed supported images', () => {
    expect(prepareLegacyPhoto('document.pdf',new Uint8Array([1,2,3]))).toBeNull()
    expect(prepareLegacyPhoto('../escape.jpg',jpeg())).toBeNull()
    expect(()=>prepareLegacyPhoto('broken.jpg',new Uint8Array([0xff,0xd8,1,2,3,4,5,6,7,8,9,10]))).toThrow()
  })
  it('rewrites only successfully migrated objects and keeps seed/nested URLs unchanged', () => {
    const migrated=new Set(['ok.jpg'])
    expect(rewriteMigratedUploadUrl('/uploads/ok.jpg','https://cdn.example',migrated)).toBe('https://cdn.example/photos/ok.jpg')
    expect(rewriteMigratedUploadUrl('/uploads/broken.jpg','https://cdn.example',migrated)).toBe('/uploads/broken.jpg')
    expect(rewriteMigratedUploadUrl('/uploads/seed/demo.jpg','https://cdn.example',migrated)).toBe('/uploads/seed/demo.jpg')
    expect(rewriteMigratedUploadUrl('/uploads/nested/path.jpg','https://cdn.example',migrated)).toBe('/uploads/nested/path.jpg')
  })
})
