export type SupportedImageType = 'jpg' | 'png' | 'webp'

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

function fail(message: string): never {
  throw new Error(`Image metadata sanitization failed: ${message}`)
}

/**
 * Remove common identifying metadata before an uploaded image can become
 * public. Pixel/image data is preserved; malformed containers fail closed.
 *
 * JPEG: EXIF/XMP (APP1), IPTC/Photoshop (APP13), and comments (COM).
 * PNG: eXIf, text chunks, and tIME.
 * WebP: EXIF and XMP chunks, with VP8X feature flags updated.
 */
export function stripImageMetadata(input: Uint8Array, type: SupportedImageType): Uint8Array {
  if (input.length < 12) fail('file is too short')

  if (type === 'jpg') {
    if (input[0] !== 0xff || input[1] !== 0xd8) fail('invalid JPEG header')
    const parts: Uint8Array[] = [input.slice(0, 2)]
    let offset = 2
    let foundScan = false

    while (offset < input.length) {
      const start = offset
      if (input[offset] !== 0xff) fail('invalid JPEG marker sequence')
      while (offset < input.length && input[offset] === 0xff) offset++
      if (offset >= input.length) fail('truncated JPEG marker')
      const marker = input[offset++]!

      if (marker === 0xda) {
        if (offset + 2 > input.length) fail('truncated JPEG scan header')
        const scanLength = (input[offset]! << 8) | input[offset + 1]!
        if (scanLength < 2 || offset + scanLength > input.length) fail('invalid JPEG scan header')
        parts.push(input.slice(start))
        foundScan = true
        break
      }

      if (marker === 0xd9) {
        parts.push(input.slice(start, offset))
        break
      }

      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push(input.slice(start, offset))
        continue
      }

      if (offset + 2 > input.length) fail('truncated JPEG segment length')
      const length = (input[offset]! << 8) | input[offset + 1]!
      const end = offset + length
      if (length < 2 || end > input.length) fail('invalid JPEG segment length')

      // APP1: EXIF/XMP; APP13: IPTC/Photoshop; COM: user comments.
      if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
        parts.push(input.slice(start, end))
      }
      offset = end
    }

    if (!foundScan || input[input.length - 2] !== 0xff || input[input.length - 1] !== 0xd9) {
      fail('JPEG scan or end marker is missing')
    }
    return concatBytes(parts)
  }

  if (type === 'png') {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (!signature.every((value, index) => input[index] === value)) fail('invalid PNG signature')
    const parts: Uint8Array[] = [input.slice(0, 8)]
    let offset = 8
    let foundEnd = false

    while (offset < input.length) {
      if (offset + 12 > input.length) fail('truncated PNG chunk')
      const length = input[offset]! * 0x1000000 +
        (input[offset + 1]! << 16) + (input[offset + 2]! << 8) + input[offset + 3]!
      const end = offset + 12 + length
      if (end > input.length) fail('invalid PNG chunk length')
      const name = String.fromCharCode(...input.slice(offset + 4, offset + 8))
      if (name === 'IEND' && length !== 0) fail('invalid PNG end chunk')

      if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(name)) {
        parts.push(input.slice(offset, end))
      }
      offset = end
      if (name === 'IEND') {
        foundEnd = true
        if (offset !== input.length) fail('unexpected data after PNG end chunk')
        break
      }
    }

    if (!foundEnd) fail('PNG end chunk is missing')
    return concatBytes(parts)
  }

  if (
    String.fromCharCode(...input.slice(0, 4)) !== 'RIFF' ||
    String.fromCharCode(...input.slice(8, 12)) !== 'WEBP'
  ) fail('invalid WebP signature')

  const declaredRiffSize = input[4]! + input[5]! * 0x100 + input[6]! * 0x10000 + input[7]! * 0x1000000
  if (declaredRiffSize !== input.length - 8) fail('invalid WebP container length')

  const parts: Uint8Array[] = []
  let offset = 12
  while (offset < input.length) {
    if (offset + 8 > input.length) fail('truncated WebP chunk header')
    const name = String.fromCharCode(...input.slice(offset, offset + 4))
    const size = input[offset + 4]! + input[offset + 5]! * 0x100 +
      input[offset + 6]! * 0x10000 + input[offset + 7]! * 0x1000000
    const end = offset + 8 + size + (size % 2)
    if (end > input.length) fail('invalid WebP chunk length')

    if (name === 'VP8X' && size < 10) fail('invalid extended WebP header')
    if (name !== 'EXIF' && name !== 'XMP ') {
      const chunk = input.slice(offset, end)
      if (name === 'VP8X') chunk[8] = chunk[8]! & ~0x0c
      parts.push(chunk)
    }
    offset = end
  }

  const output = concatBytes([
    new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    ...parts,
  ])
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(4, output.length - 8, true)
  return output
}
