// Mudaala - API route helpers.
// Explicit error handling: expected failures return typed JSON errors,
// unexpected failures are logged with context and return a generic 500.
// Failed operations are NEVER converted into success responses.

import { NextResponse } from 'next/server'
import { ZodError, type ZodType } from 'zod'
import { fieldErrors } from './validation'
import { getSessionUser } from './auth'
import { withRequestDb, db } from './db'
import { bearerAuthEnabled } from './env-flags'
import type { User } from '@prisma/client'
import { safeErrorLogMetadata } from './safe-error-log'

export class ApiError extends Error {
  status: number
  fields?: Record<string, string>
  headers?: HeadersInit
  constructor(status: number, message: string, fields?: Record<string, string>, headers?: HeadersInit) {
    super(message)
    this.status = status
    this.fields = fields
    this.headers = headers
  }
}

export function jsonError(status: number, message: string, fields?: Record<string, string>, headers?: HeadersInit): NextResponse {
  return NextResponse.json({ error: message, ...(fields ? { fields } : {}) }, { status, headers })
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status })
}

// Wrap a route handler so thrown ApiErrors become clean JSON responses.
export function route(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  return withRequestDb(handler).catch((err: unknown) => {
    if (err instanceof ApiError) {
      return jsonError(err.status, err.message, err.fields, err.headers)
    }
    if (err instanceof ZodError) {
      return jsonError(400, 'Invalid request', fieldErrors(err))
    }
    // Shared abuse controls are part of the authentication boundary. If the
    // authoritative rate-limit binding is unavailable, fail closed with a
    // controlled 503 rather than silently using per-isolate memory.
    if (err instanceof Error && err.name === 'RateLimitUnavailableError') {
      console.error('[api] shared rate-limit service unavailable')
      return jsonError(503, 'Security checks are temporarily unavailable. Please try again shortly.')
    }
    // Prisma connection/authentication failures are operational outages, not browser errors.
    // Return 503 so clients can distinguish a server/database outage from a bad request,
    // while keeping driver details and credentials out of the response.
    const errorName = err instanceof Error ? err.name : ''
    if (
      errorName === 'PrismaClientInitializationError' ||
      errorName === 'PrismaClientKnownRequestError' ||
      errorName === 'PrismaClientUnknownRequestError'
    ) {
      console.error('[api] database error', safeErrorLogMetadata(err))
      return jsonError(503, 'The market database is temporarily unavailable. Please try again in a moment.')
    }
    // Unexpected: log context server-side, never expose internals to the client.
    console.error('[api] unexpected error', safeErrorLogMetadata(err))
    return jsonError(500, 'Something went wrong. Please try again in a moment.')
  }).then((response) => {
    // Tell the browser whether this deployment supports the legacy Bearer
    // compatibility channel. Cookie-only production responses must not leave
    // reusable credentials in localStorage from older app versions.
    // API responses are private by default. Public endpoints may opt in to
    // an explicit public Cache-Control policy inside their handler; no
    // authenticated response may inherit a shared intermediary cache policy.
    if (!response.headers.has('Cache-Control')) {
      response.headers.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
      response.headers.set('CDN-Cache-Control', 'no-store')
      response.headers.set('Vary', 'Cookie, Authorization')
    }
    response.headers.set('x-mudaala-bearer-auth', bearerAuthEnabled() ? 'enabled' : 'disabled')
    return response
  })
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON')
  }
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new ApiError(400, 'Please fix the highlighted fields', fieldErrors(result.error))
  }
  return result.data
}

export async function requireUser(message = 'Sign in to continue'): Promise<User> {
  const user = await getSessionUser()
  if (!user) throw new ApiError(401, message)
  return user
}

// Seller capability is distinct from an ordinary Mudaala session. The feature
// flag is enabled only after Google OAuth is configured and the rollout is
// ready. Existing merchants were explicitly grandfathered by migration.
export async function requireSeller(message = 'Sign in to manage your shop'): Promise<User> {
  const user = await requireUser(message)
  if (process.env.SELLER_GOOGLE_REQUIRED?.trim().toLowerCase() !== 'true') return user
  if (user.sellerGoogleExempt) return user

  const googleIdentity = await db.googleIdentity.findUnique({
    where: { userId_provider: { userId: user.id, provider: 'google' } },
    select: { id: true },
  })
  if (!googleIdentity) {
    throw new ApiError(403, 'Link a Google account in Settings before managing a shop')
  }
  return user
}

// Parse comma/space separated ids or "all".
export function readIdList(raw: string | null): string[] | 'all' | null {
  if (raw === null) return null
  if (raw === 'all') return 'all'
  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean)
  return ids.length > 0 ? ids : null
}
