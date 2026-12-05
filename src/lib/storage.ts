// Mudaala - photo storage behind one interface.
//
// Development writes photos to the local disk (public/uploads, served
// statically by Next). Production points at any S3-compatible bucket -
// Cloudflare R2, Supabase Storage, MinIO - using the STORAGE_* environment
// variables. Call sites (today: the upload route; the URL-migration script)
// never know which one is behind the interface, and the choice is made per
// process from the environment, so flipping a deployment from disk to bucket
// needs no code change.
//
// The S3 provider uses the AWS SDK for SigV4 signing and S3-compatible PUT/DELETE.
// Path-style URLs (endpoint/bucket/key) work with R2, Supabase's S3 gateway
// and MinIO alike.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { Hash } from '@smithy/hash-node'
import { HttpRequest } from '@smithy/protocol-http'
import { SignatureV4 } from '@smithy/signature-v4'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { stripImageMetadata } from '@/lib/image-metadata'
import { randomBytes } from 'node:crypto'
import { isPrivatePhotoOriginalOwnedBy } from './private-photo-original-owner'

export interface PhotoStorage {
  /** Human-readable provider name for logs and health reporting. */
  readonly name: string
  /** Persist one validated photo; resolves with its PUBLIC url. */
  save(data: Buffer, extension: string, hasThumbnail?: boolean): Promise<string>
  /** Persist a WebP feed thumbnail beside its original, using a predictable sibling key. */
  saveThumbnail(originalUrl: string, data: Buffer): Promise<void>
  /** Delete one stored photo by its public URL. A URL this provider does not
   *  own resolves quietly; an already-deleted object too - deletion is
   *  idempotent because account deletion must never fail on a missing file. */
  remove(url: string): Promise<void>
}

// ---------------------------------------------------------------------------
// Local disk (development default)
// ---------------------------------------------------------------------------

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads')

export class LocalDiskStorage implements PhotoStorage {
  readonly name = 'local-disk'

  async save(data: Buffer, extension: string, hasThumbnail = false): Promise<string> {
    const name = `${randomBytes(4).toString('hex')}-${randomBytes(8).toString('hex')}${hasThumbnail ? '-t' : ''}.${extension}`
    await fs.mkdir(UPLOAD_DIR, { recursive: true })
    await fs.writeFile(path.join(UPLOAD_DIR, name), data)
    return `/uploads/${name}`
  }

  async saveThumbnail(originalUrl: string, data: Buffer): Promise<void> {
    if (!originalUrl.startsWith('/uploads/')) throw new Error('Thumbnail URL is not a local upload')
    const name = originalUrl.slice('/uploads/'.length)
    if (!name || name.includes('/') || name.includes('..')) throw new Error('Invalid local photo URL')
    const stem = name.replace(/\.[^.]+$/, '')
    await fs.writeFile(path.join(UPLOAD_DIR, `${stem}.thumb.webp`), data)
  }

  async remove(url: string): Promise<void> {
    // Only bare filenames inside UPLOAD_DIR are ours - anything with a path
    // separator or traversal is not a file this provider wrote, so it is
    // ignored rather than chased.
    const name = url.split('/').pop() ?? ''
    if (!name || name.includes('..') || name.includes('/') || !url.startsWith('/uploads/')) return
    await fs.rm(path.join(UPLOAD_DIR, name), { force: true })
    const stem = name.replace(/\.[^.]+$/, '')
    await fs.rm(path.join(UPLOAD_DIR, `${stem}.thumb.webp`), { force: true })
  }
}

// ---------------------------------------------------------------------------
// S3-compatible (Cloudflare R2, Supabase Storage, MinIO, AWS itself)
// ---------------------------------------------------------------------------

export interface S3Env {
  endpoint: string // e.g. https://<account>.r2.cloudflarestorage.com or a Supabase S3 URL
  bucket: string
  key: string
  secret: string
  publicUrl?: string // where saved objects are publicly served, e.g. https://cdn.example
  region?: string // Must match the Supabase project's configured region
  quarantineBucket?: string // Private bucket used until image moderation approves an upload
  originalsBucket?: string // Private bucket containing seller-owned, unwatermarked originals
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest()
}

/** AWS SigV4 canonical signature for one request - exported for unit tests. */
function signS3Request(
  env: S3Env,
  method: 'PUT' | 'DELETE',
  objectKey: string,
  payloadHash: string,
  now = new Date(),
): { authorization: string; amzDate: string; payloadHash: string; host: string; path: string } {
  const host = new URL(env.endpoint).host
  const region = env.region ?? 'auto'
  const service = 's3'
  const amzDate = `${now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}` // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8)
  // SigV4 signs the RFC3986-encoded URI path. Keep `/` separators but encode
  // each path segment so the canonical request is identical to what fetch sends.
  const encodePathSegment = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const path = `/${encodePathSegment(env.bucket)}/${objectKey.split('/').map(encodePathSegment).join('/')}`

  const canonicalRequest = [
    method,
    path,
    '',
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
    '',
    'host;x-amz-content-sha256;x-amz-date',
    payloadHash,
  ].join('\n')

  const scope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n')

  const signingKey = hmac(hmac(hmac(hmac(`AWS4${env.secret}`, dateStamp), region), service), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')

  const authorization = `AWS4-HMAC-SHA256 Credential=${env.key}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}`
  return { authorization, amzDate, payloadHash, host, path }
}

/** AWS SigV4 canonical signature for one PUT - exported for unit tests. */
export function signS3Put(
  env: S3Env,
  objectKey: string,
  payload: Buffer,
  now = new Date(),
): { authorization: string; amzDate: string; payloadHash: string; host: string; path: string } {
  return signS3Request(env, 'PUT', objectKey, createHash('sha256').update(payload).digest('hex'), now)
}

export class S3Storage implements PhotoStorage {
  readonly name = 's3-compatible'
  private readonly client: S3Client
  private readonly signer: SignatureV4

  constructor(private readonly env: S3Env) {
    // Let the AWS SDK own SigV4 signing. Supabase's S3 gateway is AWS-S3
    // compatible, and the SDK handles canonical URI/header rules reliably.
    this.signer = new SignatureV4({
      credentials: { accessKeyId: env.key, secretAccessKey: env.secret },
      region: env.region ?? 'eu-west-2',
      service: 's3',
      sha256: Hash.bind(null, 'sha256'),
      uriEscapePath: false,
      applyChecksum: false,
    })
    this.client = new S3Client({
      region: env.region ?? 'eu-west-2',
      endpoint: env.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.key,
        secretAccessKey: env.secret,
      },
    })
  }

  /** Create a short-lived bearer URL token for the moderation image proxy. */
  createModerationProxyToken(objectKey: string, expiresIn = 90): string {
    if (!objectKey.startsWith('pending/') || objectKey.startsWith('/') || objectKey.includes('..')) {
      throw new Error('Invalid moderation object path')
    }
    const payload = Buffer.from(JSON.stringify({ key: objectKey, exp: Date.now() + expiresIn * 1000 })).toString('base64url')
    const signature = createHmac('sha256', this.env.secret).update(payload).digest('base64url')
    return `${payload}.${signature}`
  }

  /** Resolve a signed moderation token to a private quarantine object stream. */
  async readModerationProxyObject(token: string): Promise<{ body: ReadableStream<Uint8Array>; contentType: string } | null> {
    const [payload, signature, extra] = token.split('.')
    if (!payload || !signature || extra !== undefined) return null
    const expected = createHmac('sha256', this.env.secret).update(payload).digest()
    let supplied: Buffer
    try { supplied = Buffer.from(signature, 'base64url') } catch { return null }
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null
    let decoded: { key?: unknown; exp?: unknown }
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) } catch { return null }
    if (typeof decoded.key !== 'string' || !decoded.key.startsWith('pending/') || decoded.key.startsWith('/') || decoded.key.includes('..')) return null
    if (typeof decoded.exp !== 'number' || !Number.isFinite(decoded.exp) || decoded.exp < Date.now()) return null
    const result = await this.client.send(new GetObjectCommand({
      Bucket: this.env.quarantineBucket ?? 'mudaala-photo-quarantine',
      Key: decoded.key,
    }))
    if (!result.Body) return null
    return { body: result.Body.transformToWebStream(), contentType: result.ContentType ?? 'application/octet-stream' }
  }

  /** Create a short-lived, single-object S3 URL. The secret key never leaves this Worker. */
  async createSignedObjectUrl(
    bucket: string,
    objectKey: string,
    method: 'PUT' | 'GET',
    expiresIn = 90,
  ): Promise<string> {
    if (!bucket || !objectKey || objectKey.startsWith('/') || objectKey.includes('..')) {
      throw new Error('Invalid signed storage object path')
    }
    const endpoint = new URL(this.env.endpoint)
    // Supabase recommends the direct storage hostname for S3 traffic. A
    // redirect from the project API hostname changes the Host header and
    // invalidates a presigned SigV4 URL, so sign against the storage hostname.
    if (endpoint.hostname.endsWith('.supabase.co') && !endpoint.hostname.endsWith('.storage.supabase.co')) {
      endpoint.hostname = endpoint.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co')
    }
    const encodeSegment = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    const path = endpoint.pathname.replace(/\/$/, '') + '/' + encodeSegment(bucket) + '/' + objectKey.split('/').map(encodeSegment).join('/')
    // Keep browser presigned PUTs signed with the host header only. The S3
    // presigner uses UNSIGNED-PAYLOAD for the payload hash; explicitly adding
    // x-amz-content-sha256 here would require the browser to send that header,
    // which is not part of the upload request.
    const headers: Record<string, string> = { host: endpoint.host }
    const request = new HttpRequest({
      protocol: endpoint.protocol,
      hostname: endpoint.hostname,
      port: endpoint.port ? Number(endpoint.port) : undefined,
      method,
      path,
      headers,
    })
    const signed = await this.signer.presign(request, { expiresIn })
    const url = new URL(signed.path, endpoint.origin)
    for (const [name, value] of Object.entries(signed.query ?? {})) {
      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(name, String(item)))
      else if (value !== undefined) url.searchParams.set(name, String(value))
    }
    return url.toString()
  }

  /** Sign a seller-owned original. New uploads use an opaque key; legacy photos use a deterministic private copy key. */
  async createSignedSellerOriginalUrl(photoId: string, publicExtension: string, ownerId: string, expiresIn = 60): Promise<string> {
    if (!/^[a-f0-9-]{16,36}$/i.test(photoId) || !/^(jpg|jpeg|png|webp)$/i.test(publicExtension)) {
      throw new Error('Invalid seller original reference')
    }
    const bucket = this.env.originalsBucket ?? 'mudaala-photo-originals'
    const candidates = [
      `originals/${photoId}`,
      `originals/legacy/${createHash('sha256').update(`photos/${photoId}.${publicExtension.toLowerCase()}`).digest('hex').slice(0, 32)}.${publicExtension.toLowerCase()}`,
    ]
    for (const key of candidates) {
      try {
        const head = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        // A public URL can be copied into another seller's listing. Only the
        // owner ID persisted on the private object authorizes its clean source.
        if (isPrivatePhotoOriginalOwnedBy(head.Metadata, ownerId)) {
          return this.createSignedObjectUrl(bucket, key, 'GET', expiresIn)
        }
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
        const name = (error as { name?: string }).name
        if (status === 404 || name === 'NotFound' || name === 'NoSuchKey' || name === 'NoSuchBucket') continue
        throw error
      }
    }
    throw new Error('Private original not found')
  }

  async inspectQuarantineObject(objectKey: string): Promise<{ size: number; contentType: string; header: Uint8Array }> {
    const bucket = this.env.quarantineBucket ?? 'mudaala-photo-quarantine'
    const result = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }))
    if (!Number.isFinite(result.ContentLength) || !result.ContentType) throw new Error('Uploaded object metadata is incomplete')
    const headerResult = await this.client.send(new GetObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Range: 'bytes=0-11',
    }))
    if (!headerResult.Body) throw new Error('Uploaded object has no readable content')
    const header = await headerResult.Body.transformToByteArray()
    return { size: result.ContentLength!, contentType: result.ContentType, header }
  }

  /** Strip embedded identifying metadata from a private quarantine object before moderation or publication. */
  /**
   * Create a server-only, sanitized snapshot of a pending upload.
   * The browser's signed PUT URL can still be live, so never sanitize/publish
   * the client-writable pending key in place. Only this processing key is
   * used for moderation and publication.
   */
  async sanitizeQuarantineObject(
    sourceKey: string,
    destinationKey: string,
    extension: 'jpg' | 'png' | 'webp',
    maxBytes: number,
  ): Promise<void> {
    if (!sourceKey.startsWith('pending/') || sourceKey.startsWith('/') || sourceKey.includes('..') ||
        !destinationKey.startsWith('processing/') || destinationKey.startsWith('/') || destinationKey.includes('..')) {
      throw new Error('Invalid quarantine processing path')
    }
    const bucket = this.env.quarantineBucket ?? 'mudaala-photo-quarantine'
    const expectedContentType = extension === 'jpg' ? 'image/jpeg' : extension === 'png' ? 'image/png' : 'image/webp'
    const result = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: sourceKey }))
    if (!result.Body || !Number.isFinite(result.ContentLength) || result.ContentLength! < 1 ||
        result.ContentLength! > maxBytes || result.ContentType !== expectedContentType) {
      throw new Error('Quarantine image does not meet sanitization limits')
    }
    const raw = await result.Body.transformToByteArray()
    if (raw.length !== result.ContentLength) throw new Error('Quarantine image length changed during read')
    const sanitized = stripImageMetadata(raw, extension)
    await this.client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: destinationKey,
      Body: Buffer.from(sanitized),
      ContentType: expectedContentType,
      CacheControl: 'no-store',
    }))
    // The pending object may still be writable until its presigned URL expires.
    // It is no longer trusted or used; keep processing only the private snapshot.
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: sourceKey }))
  }

  async promoteQuarantineObject(objectKey: string, destinationKey: string, contentType: string): Promise<string> {
    const sourceBucket = this.env.quarantineBucket ?? 'mudaala-photo-quarantine'
    const copySource = '/' + encodeURIComponent(sourceBucket) + '/' + objectKey.split('/').map(encodeURIComponent).join('/')
    await this.client.send(new CopyObjectCommand({
      Bucket: this.env.bucket,
      Key: destinationKey,
      CopySource: copySource,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
      MetadataDirective: 'REPLACE',
    }))
    await this.client.send(new DeleteObjectCommand({ Bucket: sourceBucket, Key: objectKey }))
    return this.publicUrlFor(destinationKey)
  }

  async promoteQuarantineObjectToPrivate(objectKey: string, destinationKey: string, contentType: string, ownerId: string): Promise<void> {
    const sourceBucket = this.env.quarantineBucket ?? 'mudaala-photo-quarantine'
    const destinationBucket = this.env.originalsBucket ?? 'mudaala-photo-originals'
    const copySource = '/' + encodeURIComponent(sourceBucket) + '/' + objectKey.split('/').map(encodeURIComponent).join('/')
    await this.client.send(new CopyObjectCommand({
      Bucket: destinationBucket,
      Key: destinationKey,
      CopySource: copySource,
      ContentType: contentType,
      CacheControl: 'private, no-store',
      Metadata: { mudaalaownerid: ownerId },
      MetadataDirective: 'REPLACE',
    }))
    await this.client.send(new DeleteObjectCommand({ Bucket: sourceBucket, Key: objectKey }))
  }

  async discardPrivateOriginal(objectKey: string): Promise<void> {
    if (!objectKey.startsWith('originals/') || objectKey.includes('..')) throw new Error('Invalid private original path')
    await this.client.send(new DeleteObjectCommand({ Bucket: this.env.originalsBucket ?? 'mudaala-photo-originals', Key: objectKey }))
  }

  async discardQuarantineObject(objectKey: string): Promise<void> {
    const bucket = this.env.quarantineBucket ?? 'mudaala-photo-quarantine'
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }))
  }

  /** Store untrusted bytes in the private quarantine bucket before publication. */
  async putQuarantine(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    if (!objectKey || objectKey.startsWith('/') || objectKey.includes('..')) {
      throw new Error('Invalid quarantine object path')
    }
    await this.client.send(new PutObjectCommand({
      Bucket: this.env.quarantineBucket ?? 'mudaala-photo-quarantine',
      Key: objectKey,
      Body: data,
      ContentType: contentType,
      CacheControl: 'no-store',
    }))
  }

  /** PUT one object; exported so the one-off URL-migration script reuses it. */
  async put(
    objectKey: string,
    data: Buffer,
    contentType = 'image/webp',
    cacheControl = 'public, max-age=31536000, immutable',
  ): Promise<void> {
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.env.bucket,
        Key: objectKey,
        Body: data,
        ContentType: contentType,
        CacheControl: cacheControl,
      }))
    } catch (error) {
      const detail = error instanceof Error ? error.message.replace(/[\r\n]+/g, ' ').slice(0, 500) : 'unknown S3 error'
      console.error(`[photo-storage] Supabase S3 PUT rejected: ${detail}`)
      throw new Error('S3 put failed')
    }
  }
  async save(data: Buffer, extension: string, hasThumbnail = false): Promise<string> {
    const key = `photos/${randomBytes(4).toString('hex')}-${randomBytes(8).toString('hex')}${hasThumbnail ? '-t' : ''}.${extension}`
    const contentType = extension === 'jpg' ? 'image/jpeg' : extension === 'png' ? 'image/png' : 'image/webp'
    await this.put(key, data, contentType)
    return this.publicUrlFor(key)
  }

  async saveThumbnail(originalUrl: string, data: Buffer): Promise<void> {
    const key = this.objectKeyFor(originalUrl)
    if (!key) throw new Error('Thumbnail URL is not owned by this storage provider')
    const thumbnailKey = key.replace(/\.[^.]+$/, '.thumb.webp')
    await this.put(thumbnailKey, data, 'image/webp')
  }

  async remove(url: string): Promise<void> {
    const key = this.objectKeyFor(url)
    if (!key) return
    try {
      await this.client.send(new DeleteObjectCommand({
        Bucket: this.env.bucket,
        Key: key,
      }))
      // Thumbnails are immutable siblings of uploaded originals.
      await this.client.send(new DeleteObjectCommand({
        Bucket: this.env.bucket,
        Key: key.replace(/\.[^.]+$/, '.thumb.webp'),
      }))
      const filename = key.split('/').pop() ?? ''
      const photo = /^([a-f0-9-]{16,36})\.(jpg|jpeg|png|webp)$/i.exec(filename)
      if (photo) {
        const photoId = photo[1]!
        await this.client.send(new DeleteObjectCommand({
          Bucket: this.env.originalsBucket ?? 'mudaala-photo-originals',
          Key: `originals/${photoId}`,
        })).catch(() => undefined)
        for (const thumbnailKey of [
          `photos/${photoId}.thumb.webp`,
          `photos/${photoId}-t.thumb.webp`,
          `photos/${photoId}-t.webp`,
        ]) {
          await this.client.send(new DeleteObjectCommand({
            Bucket: this.env.bucket,
            Key: thumbnailKey,
          })).catch(() => undefined)
        }
        const legacyDigest = createHash('sha256').update(key).digest('hex').slice(0, 32)
        await this.client.send(new DeleteObjectCommand({
          Bucket: this.env.originalsBucket ?? 'mudaala-photo-originals',
          Key: `originals/legacy/${legacyDigest}.${photo[2]!.toLowerCase()}`,
        })).catch(() => undefined)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message.replace(/[\r\n]+/g, ' ').slice(0, 500) : 'unknown S3 error'
      console.error(`[photo-storage] Supabase S3 DELETE rejected: ${detail}`)
      throw new Error('S3 delete failed')
    }
  }
  /** Resolve the public media base separately from the S3 API endpoint. */
  private publicBase(): string {
    const endpoint = new URL(this.env.endpoint)
    const configured = this.env.publicUrl?.trim()

    if (endpoint.hostname.endsWith('.supabase.co')) {
      const correctPublicBase = endpoint.origin + '/storage/v1/object/public/' + this.env.bucket
      if (configured) {
        const publicUrl = new URL(configured)
        // If a Supabase URL was configured using the S3 API path, normalize it
        // to the public-object route. Preserve a valid public URL or custom CDN.
        if (publicUrl.hostname === endpoint.hostname && /\/storage\/v1\/s3(?:\/|$)/.test(publicUrl.pathname)) {
          return correctPublicBase
        }
        if (publicUrl.hostname === endpoint.hostname && /\/storage\/v1\/object\/public\//.test(publicUrl.pathname)) {
          return publicUrl.toString().replace(/\/$/, '')
        }
        if (publicUrl.hostname !== endpoint.hostname) return configured.replace(/\/$/, '')
        if (publicUrl.pathname === '/' || publicUrl.pathname.endsWith('/' + this.env.bucket)) {
          return correctPublicBase
        }
        return configured.replace(/\/$/, '')
      }
      if (/\/storage\/v1\/s3\/?$/.test(endpoint.pathname)) return correctPublicBase
    }

    if (configured) return configured.replace(/\/$/, '')
    return this.env.endpoint.replace(/\/$/, '') + '/' + this.env.bucket
  }

  /** The object key behind a public URL, or null when the URL is not ours. */
  objectKeyFor(url: string): string | null {
    const bases = [this.publicBase(), this.env.endpoint.replace(/\/$/, '') + '/' + this.env.bucket]
    for (const base of bases) {
      if (url.startsWith(base + '/')) return url.slice(base.length + 1)
    }
    return null
  }

  /** The public URL an object is served from (media host + key). */
  publicUrlFor(objectKey: string): string {
    return this.publicBase() + '/' + objectKey
  }
}

// ---------------------------------------------------------------------------
// Provider choice - pure function so the suite can pin it
// ---------------------------------------------------------------------------

export function readStorageEnv(env: Record<string, string | undefined> = process.env): S3Env | null {
  const endpoint = env.STORAGE_ENDPOINT?.trim()
  const bucket = env.STORAGE_BUCKET?.trim()
  const key = env.STORAGE_KEY?.trim()
  const secret = env.STORAGE_SECRET?.trim()
  if (!endpoint || !bucket || !key || !secret) return null
  return {
    endpoint: endpoint.replace(/\/$/, ''),
    bucket,
    key,
    secret,
    publicUrl: env.STORAGE_PUBLIC_URL?.trim() || undefined,
    region: env.STORAGE_REGION?.trim() || 'eu-west-2',
    quarantineBucket: env.STORAGE_QUARANTINE_BUCKET?.trim() || 'mudaala-photo-quarantine',
    originalsBucket: env.STORAGE_ORIGINALS_BUCKET?.trim() || 'mudaala-photo-originals',
  }
}

export function chooseStorage(env: Record<string, string | undefined> = process.env): PhotoStorage {
  const s3 = readStorageEnv(env)
  if (s3) return new S3Storage(s3)

  // Local disk is only durable for local development. In Cloudflare Workers,
  // silently accepting a write to local disk can return a /uploads URL that
  // is not persisted across requests. Fail clearly rather than fake success.
  if (env.NODE_ENV === 'production') {
    throw new Error('Production photo storage is not configured: STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_KEY and STORAGE_SECRET are required')
  }

  return new LocalDiskStorage()
}
