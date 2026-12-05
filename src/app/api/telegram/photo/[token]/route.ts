import { getCloudflareContext } from '@opennextjs/cloudflare'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { decodeTelegramPhotoProxyToken } from '@/lib/telegram-photo-proxy'

// Telegram-facing derivative for already-public Mudaala product photos.
// The key decoder only accepts original objects in photos/; private quarantine
// and generated thumbnail keys are never served by this route.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_SOURCE_BYTES = 8 * 1024 * 1024

type ImagesBinding = {
  input(stream: ReadableStream<Uint8Array>): {
    transform(options: { width?: number; height?: number; fit?: string }): {
      output(options: { format: string; quality?: number }): Promise<{
        response(options?: { headers?: Record<string, string> }): Response
      }>
    }
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    const { token } = await context.params
    const key = decodeTelegramPhotoProxyToken(token)
    if (!key) return new Response('Not found', { status: 404 })

    const storage = chooseStorage()
    if (!(storage instanceof S3Storage)) return new Response('Not found', { status: 404 })

    const cloudflare = getCloudflareContext()
    const images = (cloudflare.env as unknown as { IMAGES?: ImagesBinding }).IMAGES
    if (!images) {
      console.error('[telegram-photo] IMAGES binding is not configured')
      return new Response('Temporarily unavailable', { status: 503 })
    }

    const url = new URL(request.url)
    const cache = (globalThis as unknown as {
      caches?: {
        default?: {
          match(request: Request): Promise<Response | undefined>
          put(request: Request, response: Response): Promise<void>
        }
      }
    }).caches?.default
    const cacheKey = new Request(url.origin + url.pathname)
    const cached = await cache?.match(cacheKey).catch(() => undefined)
    if (cached) return cached

    const source = await fetch(storage.publicUrlFor(key), { signal: AbortSignal.timeout(8000) })
    if (source.status === 404) return new Response('Not found', { status: 404 })
    if (!source.ok || !source.body) return new Response('Temporarily unavailable', { status: 502 })

    const declaredLength = source.headers.get('content-length')
    if (declaredLength && Number.isFinite(Number(declaredLength)) && Number(declaredLength) > MAX_SOURCE_BYTES) {
      await source.body.cancel().catch(() => undefined)
      return new Response('Too large', { status: 413 })
    }

    let bytesRead = 0
    let tooLarge = false
    const boundedBody = source.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytesRead += chunk.byteLength
        if (bytesRead > MAX_SOURCE_BYTES) {
          tooLarge = true
          controller.error(new Error('Source image exceeds the Telegram conversion limit'))
          return
        }
        controller.enqueue(chunk)
      },
    }))

    let response: Response
    try {
      const output = await images.input(boundedBody)
        .transform({ width: 1200, height: 1200, fit: 'scale-down' })
        .output({ format: 'image/jpeg', quality: 85 })
      response = output.response({
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        },
      })
    } catch (error) {
      if (tooLarge) return new Response('Too large', { status: 413 })
      throw error
    }
    if (!response.ok || !response.body) return new Response('Image conversion failed', { status: 502 })

    if (cache) cloudflare.ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => undefined))
    return response
  } catch (error) {
    console.error('[telegram-photo] conversion failed', error instanceof Error ? error.name : 'unknown')
    return new Response('Temporarily unavailable', { status: 503 })
  }
}
