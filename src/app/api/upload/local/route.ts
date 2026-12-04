// Authenticated same-origin photo upload. Image bytes are validated and moderated
// before storage, avoiding browser-to-storage cross-origin transfers.
// Photo upload - the ONLY way images enter Mudaala.
// requireSeller: uploads are a seller action, buyers never need this.
// Trust is decided by magic bytes, never by the filename a client claims -
// "evil.png" that is really text (or worse) is rejected before it is decoded.
// Accepted JPEG, PNG and WebP uploads are validated by magic bytes before
// being stored. Cloudflare Workers does not run sharp's native binaries, so
// this route preserves the supported original format instead of re-encoding.
// Storage sits behind an interface (src/lib/storage.ts): development writes
// to the local disk (public/uploads, served statically by Next), production
// writes to any S3-compatible bucket (Cloudflare R2, Supabase Storage) using
// the STORAGE_* environment variables. The route itself never knows which.

import { randomBytes } from 'node:crypto'
import { ApiError, route, jsonOk, requireSeller } from '@/lib/api'
import { hit, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { moderateImageContent, moderateImageUrl } from '@/lib/image-moderation'

const MAX_BYTES = 8 * 1024 * 1024 // 8MB upload limit

// Read the first bytes and say what the file REALLY is, if anything we accept.
function sniffImage(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) return 'png'
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // "RIFF"
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // "WEBP"
  ) return 'webp'
  return null
}

// Strip embedded metadata without decoding/re-encoding the image. This keeps
// the upload route compatible with Workers while preventing EXIF GPS and common
// text/XMP metadata from becoming public alongside the photo.
function stripImageMetadata(input: Uint8Array, type: 'jpg' | 'png' | 'webp'): Uint8Array {
  if (type === 'jpg') {
    if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return input
    const parts: Uint8Array[] = [input.slice(0, 2)]
    let offset = 2
    while (offset < input.length && input[offset] === 0xff) {
      const start = offset
      while (offset < input.length && input[offset] === 0xff) offset++
      if (offset >= input.length) break
      const marker = input[offset++]
      if (marker === 0xda) { parts.push(input.slice(start)); break }
      if (marker === 0xd9 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push(input.slice(start, offset))
        continue
      }
      if (offset + 2 > input.length) { parts.push(input.slice(start)); break }
      const length = (input[offset] << 8) | input[offset + 1]
      const end = offset + length
      if (length < 2 || end > input.length) { parts.push(input.slice(start)); break }
      // APP1 (EXIF/XMP), APP13 (Photoshop/IPTC) and COM can contain location
      // or identifying metadata. The compressed image data remains untouched.
      if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) parts.push(input.slice(start, end))
      offset = end
    }
    return concatBytes(parts)
  }

  if (type === 'png') {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (input.length < 8 || !signature.every((v, i) => input[i] === v)) return input
    const parts: Uint8Array[] = [input.slice(0, 8)]
    let offset = 8
    while (offset + 12 <= input.length) {
      const length = (input[offset] * 0x1000000) + (input[offset + 1] << 16) + (input[offset + 2] << 8) + input[offset + 3]
      const end = offset + 12 + length
      if (end > input.length) { parts.push(input.slice(offset)); break }
      const typeName = String.fromCharCode(...input.slice(offset + 4, offset + 8))
      if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(typeName)) parts.push(input.slice(offset, end))
      offset = end
      if (typeName === 'IEND') {
        if (offset < input.length) parts.push(input.slice(offset))
        break
      }
    }
    return concatBytes(parts)
  }

  if (input.length < 12 || String.fromCharCode(...input.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...input.slice(8, 12)) !== 'WEBP') return input
  const parts: Uint8Array[] = []
  let offset = 12
  while (offset + 8 <= input.length) {
    const name = String.fromCharCode(...input.slice(offset, offset + 4))
    const size = input[offset + 4] | (input[offset + 5] << 8) | (input[offset + 6] << 16) | (input[offset + 7] << 24)
    const end = offset + 8 + size + (size % 2)
    if (size < 0 || end > input.length) { parts.push(input.slice(offset)); break }
    if (name !== 'EXIF' && name !== 'XMP ') {
      const chunk = input.slice(offset, end)
      // VP8X feature flags: clear EXIF and XMP presence bits when those chunks
      // are removed, preserving a valid extended WebP container.
      if (name === 'VP8X' && size >= 1) chunk[8] = chunk[8] & ~0x0c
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

export async function POST(request: Request) {
    return route(async () => {
    const user = await requireSeller('Sign in to upload photos')

    // 30 photos per user per hour: a whole catalogue shoot in a sitting is
    // fine; bulk-filling the disk is not. The IP bucket rides beside it so
    // one machine juggling accounts cannot multiply the budget.
    const ip = getClientIp(request)
    const ipVerdict = await hit(`upload:ip:${ip}`, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS)
    if (!ipVerdict.ok) {
      throw new ApiError(429, 'That is a lot of photos - please wait a while before uploading more')
    }
    const verdict = await hit(`upload:user:${user.id}`, UPLOAD_HOUR_MAX, UPLOAD_WINDOW_MS)
    if (!verdict.ok) {
      throw new ApiError(429, 'That is a lot of photos - please wait a while before uploading more')
    }

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File) || file.size === 0) {
      throw new ApiError(400, 'Choose a photo to upload')
    }
    if (file.size > MAX_BYTES) {
      throw new ApiError(413, 'That photo is too large - 8MB is the limit')
    }

    // Magic bytes, not the filename, decide acceptance.
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const detectedType = sniffImage(head)
    if (!detectedType) {
      throw new ApiError(400, 'That file is not a JPEG, PNG or WebP image')
    }

    // Cloudflare Workers cannot run sharp's native binaries, so the browser
    // supplies a small WebP rendition while this route preserves the original.
    // Validate both files before writing either one to avoid orphaned uploads.
    const thumbnailFile = form?.get('thumbnail')
    let thumbnailInput: Buffer | null = null
    if (thumbnailFile instanceof File && thumbnailFile.size > 0) {
      if (thumbnailFile.size > 250 * 1024) {
        throw new ApiError(413, 'The small photo preview is too large - please choose the photo again')
      }
      const thumbnailHead = new Uint8Array(await thumbnailFile.slice(0, 12).arrayBuffer())
      if (sniffImage(thumbnailHead) !== 'webp') {
        throw new ApiError(400, 'The small photo preview must be WebP')
      }
      const thumbnailBytes = new Uint8Array(await thumbnailFile.arrayBuffer())
      thumbnailInput = Buffer.from(stripImageMetadata(thumbnailBytes, 'webp'))
    }

    const original = new Uint8Array(await file.arrayBuffer())
    const input = Buffer.from(stripImageMetadata(original, detectedType))
    // The browser submits the clean source separately from the public,
    // attributed rendition. Older clients remain compatible during rollout.
    const originalFile = form?.get('original')
    let originalInput = input
    let originalExt = detectedType
    if (originalFile instanceof File && originalFile.size > 0) {
      if (originalFile.size > MAX_BYTES) throw new ApiError(413, 'The original photo is too large - 8MB is the limit')
      const originalHead = new Uint8Array(await originalFile.slice(0, 12).arrayBuffer())
      const detectedOriginalType = sniffImage(originalHead)
      if (!detectedOriginalType) throw new ApiError(400, 'The clean source must be a JPEG, PNG or WebP image')
      const originalBytes = new Uint8Array(await originalFile.arrayBuffer())
      originalExt = detectedOriginalType
      originalInput = Buffer.from(stripImageMetadata(originalBytes, detectedOriginalType))
    }

    const storage = chooseStorage()
    let url: string

    if (storage instanceof S3Storage) {
      // Cloudflare Workers have a 10 ms default CPU budget. Base64-encoding an
      // image for moderation inside this request can exhaust it and return a
      // platform-level 503 (exceededCpu). Keep the upload same-origin, store it
      // privately first, then let the moderation provider fetch a short-lived
      // signed URL. The image bytes never need to be base64-encoded by the Worker.
      const id = randomBytes(8).toString('hex')
      const ext = detectedType
      const originalKey = `pending/${user.id}/${id}.${originalExt}`
      const thumbnailKey = thumbnailInput ? `pending/${user.id}/${id}-t.thumb.webp` : null
      const discardQuarantine = async () => {
        await storage.discardQuarantineObject(originalKey).catch(() => undefined)
        if (thumbnailKey) await storage.discardQuarantineObject(thumbnailKey).catch(() => undefined)
      }

      try {
        await storage.putQuarantine(originalKey, originalInput, originalExt === 'jpg' ? 'image/jpeg' : originalExt === 'png' ? 'image/png' : 'image/webp')
        if (thumbnailInput && thumbnailKey) {
          await storage.putQuarantine(thumbnailKey, thumbnailInput, 'image/webp')
        }
      } catch (err) {
        await discardQuarantine()
        console.error('[upload] quarantined storage write failed:', err instanceof Error ? err.name : 'unknown')
        throw new ApiError(502, 'The photo could not be stored right now. Please try again')
      }

      const moderateQuarantinedObject = async (key: string) => {
        // The moderation provider cannot reliably fetch Supabase S3 presigned
        // URLs. Give it a short-lived HTTPS URL on this Worker instead; the
        // proxy validates an HMAC token and streams only this private object.
        const token = storage.createModerationProxyToken(key, 90)
        const proxyUrl = new URL(`/api/moderation-image/${encodeURIComponent(token)}`, request.url)
        return moderateImageUrl(proxyUrl.toString())
      }

      const moderation = await moderateQuarantinedObject(originalKey)
      if (moderation.status === 'blocked') {
        await discardQuarantine()
        throw new ApiError(400, 'This photo appears to contain explicit sexual content, which is not allowed on Mudaala. Please choose another photo.')
      }
      if (moderation.status !== 'safe') {
        await discardQuarantine()
        console.error('[upload] image moderation unavailable', {
          status: moderation.status,
          providerStatus: moderation.status === 'unavailable' ? moderation.providerStatus : undefined,
          providerErrorCode: moderation.status === 'unavailable' ? moderation.providerErrorCode : undefined,
          providerErrorType: moderation.status === 'unavailable' ? moderation.providerErrorType : undefined,
          providerErrorParam: moderation.status === 'unavailable' ? moderation.providerErrorParam : undefined,
          providerRequestId: moderation.status === 'unavailable' ? moderation.providerRequestId : undefined,
        })
        throw new ApiError(503, 'Photo safety checks are temporarily unavailable. Please try again later.')
      }

      if (thumbnailKey) {
        const thumbnailModeration = await moderateQuarantinedObject(thumbnailKey)
        if (thumbnailModeration.status !== 'safe') {
          await discardQuarantine()
          if (thumbnailModeration.status === 'blocked') {
            throw new ApiError(400, 'The photo preview appears to contain explicit sexual content. Please choose the photo again.')
          }
          console.error('[upload] thumbnail moderation unavailable', {
            status: thumbnailModeration.status,
            providerStatus: thumbnailModeration.status === 'unavailable' ? thumbnailModeration.providerStatus : undefined,
          })
          throw new ApiError(503, 'Photo safety checks are temporarily unavailable. Please try again later.')
        }
      }

      try {
        const contentType = ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp'
        await storage.promoteQuarantineObjectToPrivate(originalKey, `originals/${id}.${originalExt}`, originalExt === 'jpg' ? 'image/jpeg' : originalExt === 'png' ? 'image/png' : 'image/webp')
        try {
          const publicKey = `photos/${id}.${ext}`
          await storage.put(publicKey, input, contentType)
          url = storage.publicUrlFor(publicKey)
        } catch (publicError) {
          await storage.discardPrivateOriginal(`originals/${id}.${originalExt}`).catch(() => undefined)
          throw publicError
        }
      } catch (err) {
        await discardQuarantine()
        console.error('[upload] approved photo could not be published:', err instanceof Error ? err.name : 'unknown')
        throw new ApiError(502, 'The photo could not be stored right now. Please try again')
      }

      if (thumbnailInput && thumbnailKey) {
        try {
          await storage.promoteQuarantineObject(thumbnailKey, `photos/${id}-t.thumb.webp`, 'image/webp')
        } catch (err) {
          await storage.discardQuarantineObject(thumbnailKey).catch(() => undefined)
          console.error('[upload] thumbnail promotion failed:', err instanceof Error ? err.name : 'unknown')
        }
      }
    } else {
      // Local development can still moderate in-memory bytes when configured.
      // Production storage uses the URL-based path above to stay within the
      // Worker CPU budget; production remains fail-closed if moderation is down.
      if (process.env.OPENAI_MODERATION_API_KEY || process.env.NODE_ENV === 'production') {
        const moderation = await moderateImageContent(input, detectedType)
        if (moderation.status === 'blocked') {
          throw new ApiError(400, 'This photo appears to contain explicit sexual content, which is not allowed on Mudaala. Please choose another photo.')
        }
        if (moderation.status !== 'safe') {
          console.error('[upload] image moderation unavailable', {
            status: moderation.status,
            providerStatus: moderation.status === 'unavailable' ? moderation.providerStatus : undefined,
          })
          throw new ApiError(503, 'Photo safety checks are temporarily unavailable. Please try again later.')
        }

        if (thumbnailInput) {
          const thumbnailModeration = await moderateImageContent(thumbnailInput, 'webp')
          if (thumbnailModeration.status === 'blocked') {
            throw new ApiError(400, 'The photo preview appears to contain explicit sexual content. Please choose the photo again.')
          }
          if (thumbnailModeration.status !== 'safe') {
            console.error('[upload] thumbnail moderation unavailable', {
              status: thumbnailModeration.status,
              providerStatus: thumbnailModeration.status === 'unavailable' ? thumbnailModeration.providerStatus : undefined,
            })
            throw new ApiError(503, 'Photo safety checks are temporarily unavailable. Please try again later.')
          }
        }
      }

      try {
        url = await storage.save(input, detectedType, thumbnailInput !== null)
      } catch (err) {
        console.error('[upload] storage write failed:', err instanceof Error ? err.name : 'unknown')
        throw new ApiError(502, 'The photo could not be stored right now. Please try again')
      }
      if (thumbnailInput) {
        try {
          await storage.saveThumbnail(url, thumbnailInput)
        } catch (err) {
          console.error('[upload] thumbnail write failed:', err instanceof Error ? err.name : 'unknown')
        }
      }
    }

    return jsonOk({ url }, 201)
  })
}
