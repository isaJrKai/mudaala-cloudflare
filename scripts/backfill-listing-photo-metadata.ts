import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import sharp from 'sharp'

type PhotoMetadata = { url: string; width: number; height: number; dominantColor: string }

const args = new Set(process.argv.slice(2))
const apply = args.has('--apply')
const limitArg = process.argv.find((value) => value.startsWith('--limit='))
const limit = Math.max(1, Math.min(500, Number(limitArg?.split('=')[1] ?? 100) || 100))
const cursorArg = process.argv.find((value) => value.startsWith('--cursor='))
let cursor = cursorArg?.slice('--cursor='.length) || undefined

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL
if (!connectionString) throw new Error('Set DIRECT_URL or DATABASE_URL for the isolated backfill job.')

const appOrigin = process.env.APP_ORIGIN || 'https://mudaala.store'
const allowedHosts = new Set([
  new URL(appOrigin).hostname,
  'xuzdkfqahshokenlgvjh.supabase.co',
  ...(process.env.PHOTO_METADATA_ALLOWED_HOSTS || '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean),
])
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString, max: 2, connectionTimeoutMillis: 5_000 }),
})

function photosFromStoredValue(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0 && entry.length <= 500).slice(0, 4)
      : []
  } catch {
    return []
  }
}

function metadataFromStoredValue(raw: string): PhotoMetadata[] {
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.filter((entry): entry is PhotoMetadata =>
      Boolean(entry) && typeof entry === 'object'
      && typeof (entry as PhotoMetadata).url === 'string'
      && Number.isInteger((entry as PhotoMetadata).width)
      && Number.isInteger((entry as PhotoMetadata).height)
      && typeof (entry as PhotoMetadata).dominantColor === 'string',
    ).slice(0, 4)
  } catch {
    return []
  }
}

function safePhotoUrl(value: string): string | null {
  try {
    const url = new URL(value, appOrigin)
    if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname.toLowerCase())) return null
    return url.toString()
  } catch {
    return null
  }
}

async function inspectPhoto(photoUrl: string): Promise<PhotoMetadata | null> {
  const safeUrl = safePhotoUrl(photoUrl)
  if (!safeUrl) return null

  const response = await fetch(safeUrl, {
    signal: AbortSignal.timeout(12_000),
    headers: { accept: 'image/jpeg,image/png,image/webp' },
  })
  if (!response.ok) return null
  const declaredLength = Number(response.headers.get('content-length') || 0)
  if (declaredLength > 8 * 1024 * 1024) return null
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > 8 * 1024 * 1024) return null

  const image = sharp(bytes, { limitInputPixels: 50_000_000 })
  const metadata = await image.metadata()
  if (!metadata.width || !metadata.height || metadata.width > 20_000 || metadata.height > 20_000) return null

  const sample = await image
    .resize(8, 8, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer()
  let red = 0
  let green = 0
  let blue = 0
  let pixels = 0
  for (let index = 0; index + 2 < sample.length; index += 3) {
    red += sample[index] ?? 0
    green += sample[index + 1] ?? 0
    blue += sample[index + 2] ?? 0
    pixels++
  }
  if (!pixels) return null
  const hex = [red, green, blue]
    .map((channel) => Math.round(channel / pixels).toString(16).padStart(2, '0'))
    .join('')
  return {
    url: photoUrl,
    width: metadata.width,
    height: metadata.height,
    dominantColor: '#' + hex,
  }
}

async function main() {
  let scanned = 0
  let updated = 0
  let skipped = 0
  try {
    while (true) {
      const rows = await prisma.listing.findMany({
        where: cursor
          ? { id: { gt: cursor }, photos: { not: '[]' } }
          : { photos: { not: '[]' } },
        orderBy: { id: 'asc' },
        take: limit,
        select: { id: true, photos: true, photoMetadata: true },
      })
      if (rows.length === 0) break
      for (const row of rows) {
        scanned++
        const photos = photosFromStoredValue(row.photos)
        const existing = metadataFromStoredValue(row.photoMetadata).filter((entry) => photos.includes(entry.url))
        const known = new Set(existing.map((entry) => entry.url))
        const next = [...existing]
        for (const url of photos) {
          if (known.has(url)) continue
          try {
            const metadata = await inspectPhoto(url)
            if (metadata) next.push(metadata)
            else skipped++
          } catch {
            skipped++
          }
        }
        const serialized = JSON.stringify(next)
        if (serialized === row.photoMetadata) continue
        if (!apply) {
          updated++
          continue
        }
        const result = await prisma.listing.updateMany({
          where: { id: row.id, photos: row.photos, photoMetadata: row.photoMetadata },
          data: { photoMetadata: serialized },
        })
        updated += result.count
      }
      cursor = rows[rows.length - 1]!.id
      if (rows.length < limit) break
    }
    console.log(JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      scanned,
      rowsReadyOrUpdated: updated,
      photosSkipped: skipped,
      nextCursor: cursor ?? null,
    }))
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch(async (error) => {
  console.error('Photo metadata backfill failed:', error instanceof Error ? error.message : 'unknown error')
  await prisma.$disconnect().catch(() => undefined)
  process.exitCode = 1
})
