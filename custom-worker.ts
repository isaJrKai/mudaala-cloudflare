// @ts-ignore .open-next/worker.js is generated during the OpenNext build.
import { default as handler } from './.open-next/worker.js'
import { getWorkersDevMigrationResponse } from './src/lib/workers-dev-migration.mjs'
export { RateLimitShard } from './src/lib/rate-limit-do'

type MudaalaWorkerEnv = CloudflareEnv & {
  ASSETS?: { fetch(request: Request): Promise<Response> }
  CRON_SECRET?: string
  APP_ORIGIN?: string
  NEXT_PUBLIC_APP_URL?: string
}

interface ScheduledEventLike {
  cron: string
  scheduledTime: number
}

interface ScheduledContextLike {
  waitUntil(promise: Promise<unknown>): void
}

function getCronOrigin(env: MudaalaWorkerEnv): string {
  const origin = env.APP_ORIGIN ?? env.NEXT_PUBLIC_APP_URL
  if (!origin) throw new Error('APP_ORIGIN or NEXT_PUBLIC_APP_URL must be configured for scheduled jobs')
  const parsed = new URL(origin)
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('Scheduled job origin must use HTTPS outside local development')
  }
  return parsed.origin
}

async function postCronEndpoint(path: string, event: ScheduledEventLike, env: MudaalaWorkerEnv): Promise<void> {
  if (!env.CRON_SECRET) throw new Error('CRON_SECRET is not bound; refusing to run scheduled jobs')
  const target = new URL(path, getCronOrigin(env))
  const response = await fetch(target, {
    method: 'POST',
    headers: { accept: 'application/json', 'x-cron-secret': env.CRON_SECRET },
  })
  const responseText = await response.text()
  if (!response.ok) {
    throw new Error(path + ' failed with HTTP ' + response.status + ': ' + responseText.slice(0, 250))
  }
  let result: unknown = responseText
  try { result = JSON.parse(responseText) } catch { /* bounded text is enough */ }
  console.log(JSON.stringify({
    event: 'mudaala_scheduled_job_completed',
    cron: event.cron,
    scheduledTime: event.scheduledTime,
    path,
    status: response.status,
    result,
  }))
}

async function runScheduledJobs(event: ScheduledEventLike, env: MudaalaWorkerEnv): Promise<void> {
  // Hourly opportunities are evaluated against each merchant's own timezone.
  await postCronEndpoint('/api/cron/growth-coach', event, env)

  // Process a bounded page of owner-requested, read-only supplier restock reviews.
  await postCronEndpoint('/api/cron/supplier-restock-reviews', event, env)

  // Preserve the existing daily expiry/price-snapshot maintenance at 03:00 UTC.
  if (new Date(event.scheduledTime).getUTCHours() === 3 && new Date(event.scheduledTime).getUTCMinutes() === 0) {
    await postCronEndpoint('/api/cron/sweep', event, env)
  }
}

const CANONICAL_PUBLIC_ASSET_PATHS = new Set([
  '/apple-touch-icon.png',
  '/favicon.svg',
  '/logo.svg',
  '/manifest.webmanifest',
  '/mudaala-african-textile.svg',
  '/mudaala-icon-v3.svg',
  '/mudaala-mark.svg',
  '/sw.js',
])

async function handleFetch(...args: Parameters<typeof handler.fetch>): Promise<Response> {
  const [request] = args
  const env = args[1] as MudaalaWorkerEnv

  // The workers.dev hostname is a migration-only surface. Check it before
  // any asset pass-through so legacy file URLs remain retired with HTTP 410.
  const migrationResponse = getWorkersDevMigrationResponse(request)
  if (migrationResponse) return migrationResponse

  const pathname = new URL(request.url).pathname

  // With file-like paths routed through the Worker first, explicitly pass the
  // known canonical public assets to Cloudflare's static asset binding. Without
  // this, OpenNext treats them as app routes and responds 404 instead of letting
  // the platform serve the files.
  if (CANONICAL_PUBLIC_ASSET_PATHS.has(pathname) || pathname.startsWith('/_next/static/')) {
    if (!env.ASSETS) return new Response('Not found', { status: 404 })
    return env.ASSETS.fetch(request)
  }

  const response = await handler.fetch(...args)
  const hasAuthCredential = request.headers.has('cookie') || request.headers.has('authorization')
  if (pathname !== '/api/auth/me' && !(pathname.startsWith('/api/') && hasAuthCredential)) return response

  // Next.js/OpenNext can rewrite framework Vary headers after the App Router
  // handler returns. Enforce private cache policy at the outer Worker boundary
  // for every authenticated API response, not just the session endpoint.
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
  headers.set('CDN-Cache-Control', 'no-store')
  const vary = (headers.get('Vary') ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!vary.some((value) => value.toLowerCase() === 'cookie')) vary.push('Cookie')
  if (request.headers.has('authorization') && !vary.some((value) => value.toLowerCase() === 'authorization')) vary.push('Authorization')
  headers.set('Vary', vary.join(', '))

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const worker = {
  fetch: handleFetch,
  scheduled(event: ScheduledEventLike, env: MudaalaWorkerEnv, ctx: ScheduledContextLike) {
    ctx.waitUntil(runScheduledJobs(event, env))
  },
}

export default worker
