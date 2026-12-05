import { stripImageMetadata, type SupportedImageType } from './image-metadata'

export interface PreparedLegacyPhoto {
  extension: SupportedImageType
  contentType: string
  data: Uint8Array
}

/**
 * Prepare one root-level legacy upload for public-bucket migration.
 * Only the same JPEG/PNG/WebP formats accepted by the live upload route pass.
 * Invalid containers throw from the shared fail-closed metadata sanitizer.
 */
export function prepareLegacyPhoto(name: string, bytes: Uint8Array): PreparedLegacyPhoto | null {
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) return null

  const extension = name.toLowerCase().split('.').pop()
  let imageType: SupportedImageType
  let contentType: string
  if (extension === 'jpg' || extension === 'jpeg') {
    imageType = 'jpg'
    contentType = 'image/jpeg'
  } else if (extension === 'png') {
    imageType = 'png'
    contentType = 'image/png'
  } else if (extension === 'webp') {
    imageType = 'webp'
    contentType = 'image/webp'
  } else {
    return null
  }

  return {
    extension: imageType,
    contentType,
    data: stripImageMetadata(bytes, imageType),
  }
}

/**
 * Rewrite only a single root-level /uploads/<filename> URL when that exact
 * object was actually sanitized and uploaded successfully. Seed, nested,
 * unsupported and failed uploads remain on their original local URL.
 */
export function rewriteMigratedUploadUrl(
  url: string,
  publicBase: string,
  migratedNames: ReadonlySet<string>,
): string {
  const match = /^\/uploads\/([^/]+)$/.exec(url)
  if (!match) return url
  const name = match[1]
  if (name === 'seed' || name.startsWith('seed/') || !migratedNames.has(name)) return url
  return `${publicBase.replace(/\/$/, '')}/photos/${name}`
}
