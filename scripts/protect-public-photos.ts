/**
 * Mudaala legacy-photo protection migration.
 *
 * Default is a read-only dry run. Pass --apply to copy each referenced public
 * image into the private originals bucket, then replace the public object with
 * a branded derivative. Public object keys and database URLs never change.
 *
 * Re-runs are safe: an existing private original is always the source of the
 * public derivative, preventing repeated watermark overlays.
 */
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { PrismaClient } from '@prisma/client'
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { readStorageEnv, S3Storage } from '../src/lib/storage'

const APPLY = process.argv.includes('--apply')
const prisma = new PrismaClient()

function contentTypeFor(ext: string): string {
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  return 'image/webp'
}

function watermarkSvg(width: number, shopCode?: string | null): Buffer {
  const height = Math.max(42, Math.round(width * 0.075))
  const fontSize = Math.max(16, Math.min(42, Math.round(width * 0.032)))
  const label = (shopCode && /^[A-Za-z0-9-]{2,24}$/.test(shopCode) ? `MUDAALA · ${shopCode}` : 'MUDAALA')
  const escaped = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height}" fill="#113a2a" fill-opacity=".72"/><text x="${width - 18}" y="${Math.round(height * .67)}" text-anchor="end" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700" fill="#fff">${escaped}</text></svg>`)
}

async function readObject(client: S3Client, bucket: string, key: string): Promise<Buffer> {
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  if (!result.Body) throw new Error(`Object has no body: ${key}`)
  return Buffer.from(await result.Body.transformToByteArray())
}

async function exists(client: S3Client, bucket: string, key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return true
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    if (status === 404 || (error as { name?: string }).name === 'NotFound') return false
    throw error
  }
}

async function main() {
  const env = readStorageEnv()
  if (!env) throw new Error('STORAGE_ENDPOINT/BUCKET/KEY/SECRET are required')
  const storage = new S3Storage(env)
  const endpoint = new URL(env.endpoint)
  if (endpoint.hostname.endsWith('.supabase.co') && !endpoint.hostname.endsWith('.storage.supabase.co')) {
    endpoint.hostname = endpoint.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co')
  }
  const client = new S3Client({
    region: env.region ?? 'eu-west-2',
    endpoint: endpoint.toString(),
    forcePathStyle: true,
    credentials: { accessKeyId: env.key, secretAccessKey: env.secret },
  })
  const privateBucket = env.originalsBucket ?? 'mudaala-photo-originals'
  const references = new Map<string, { shopCode: string | null; owners: Set<string> }>()
  const add = (url: string | null, ownerId: string, shopCode: string | null) => {
    if (!url) return
    const key = storage.objectKeyFor(url)
    if (!key || !key.startsWith('photos/')) return
    const current = references.get(key) ?? { shopCode, owners: new Set<string>() }
    current.owners.add(ownerId)
    if (!current.shopCode) current.shopCode = shopCode
    references.set(key, current)
  }

  const listings = await prisma.listing.findMany({
    where: { isSeed: false },
    select: { photos: true, userId: true, user: { select: { isSeed: true, profile: { select: { shopCode: true } } } } },
  })
  for (const listing of listings) {
    if (listing.user.isSeed) continue
    let photos: unknown
    try { photos = JSON.parse(listing.photos) } catch { continue }
    if (!Array.isArray(photos)) continue
    for (const url of photos) if (typeof url === 'string') add(url, listing.userId, listing.user.profile?.shopCode ?? null)
  }

  const profiles = await prisma.businessProfile.findMany({
    where: { isSeed: false },
    select: { userId: true, shopCode: true, photoUrl: true, coverPhotoUrl: true },
  })
  for (const profile of profiles) {
    add(profile.photoUrl, profile.userId, profile.shopCode)
    add(profile.coverPhotoUrl, profile.userId, profile.shopCode)
  }

  const showroomItems = await prisma.showroomItem.findMany({
    select: { userId: true, photoUrl: true, user: { select: { isSeed: true, profile: { select: { shopCode: true } } } } },
  })
  for (const item of showroomItems) {
    if (item.user.isSeed) continue
    add(item.photoUrl, item.userId, item.user.profile?.shopCode ?? null)
  }

  const manifest: Array<{ key: string; privateKey: string; status: string; ownerCount: number }> = []
  for (const [key, owner] of references) {
    const filename = key.split('/').pop() ?? ''
    const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg'
    const digest = createHash('sha256').update(key).digest('hex').slice(0, 32)
    const privateKey = `originals/legacy/${digest}.${ext}`
    manifest.push({ key, privateKey, status: 'planned', ownerCount: owner.owners.size })
  }

  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY RUN'}`)
  console.log(`Unique referenced public images: ${references.size}`)
  console.log(`Private originals bucket: ${privateBucket}`)

  for (const [key, owner] of references) {
    const filename = key.split('/').pop() ?? ''
    const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg'
    const privateKey = `originals/legacy/${createHash('sha256').update(key).digest('hex').slice(0, 32)}.${ext}`
    const status = { key, privateKey, status: 'planned', ownerCount: owner.owners.size }
    if (!APPLY) continue

    // The private copy is the source of truth on reruns. Never watermark an
    // already-watermarked public copy.
    let original: Buffer
    if (await exists(client, privateBucket, privateKey)) {
      original = await readObject(client, privateBucket, privateKey)
      status.status = 'private-copy-exists'
    } else {
      original = await readObject(client, env.bucket, key)
      await client.send(new PutObjectCommand({
        Bucket: privateBucket,
        Key: privateKey,
        Body: original,
        ContentType: contentTypeFor(ext),
        CacheControl: 'private, no-store',
      }))
      status.status = 'private-copy-created'
    }

    const metadata = await sharp(original).metadata()
    if (!metadata.width || !metadata.height) throw new Error(`Cannot read image dimensions: ${key}`)
    const overlay = watermarkSvg(metadata.width, owner.shopCode)
    let derivative = sharp(original).composite([{ input: overlay, gravity: 'southeast' }])
    if (ext === 'png') derivative = derivative.png()
    else if (ext === 'webp') derivative = derivative.webp({ quality: 86 })
    else derivative = derivative.jpeg({ quality: 86 })
    const publicBytes = await derivative.toBuffer()
    await client.send(new PutObjectCommand({
      Bucket: env.bucket,
      Key: key,
      Body: publicBytes,
      ContentType: contentTypeFor(ext),
      CacheControl: 'public, max-age=31536000, immutable',
    }))
    status.status = 'private-original-backed-up-and-public-image-watermarked'
    console.log(status.status, key)
  }

  await writeFile('mudaala-photo-protection-manifest.json', JSON.stringify(manifest, null, 2))
  console.log(`Manifest written. ${APPLY ? 'Migration applied; URLs were not changed.' : 'No production objects were changed. Re-run with --apply after review.'}`)
  await client.destroy()
}

main().catch((error) => {
  console.error('Photo protection migration failed:', error instanceof Error ? error.message : 'unknown error')
  process.exitCode = 1
}).finally(async () => prisma.$disconnect())
