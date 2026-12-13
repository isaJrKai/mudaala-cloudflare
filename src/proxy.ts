// Next.js proxy (the layer formerly known as middleware).
//
// Security responsibilities:
// 1. Generate a per-request CSP nonce and forward the policy to Next.js so
//    framework-generated scripts receive the nonce without unsafe-inline.
// 2. Enforce the same-origin / exact trusted-preview Origin boundary for writes.
// 3. Stamp the request path for public listing/shop not-found boundaries.

import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { buildContentSecurityPolicy, frameOptionsForAncestors } from '@/lib/content-security-policy'
import { getClientIp } from '@/lib/client-ip'
import { evaluateApiRateLimit } from '@/lib/api-rate-limit-guard'
import { hit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { requiresExplicitOriginForMutation } from '@/lib/privileged-origin'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function parseOrigin(rawOrigin: string): URL | null {
  try {
    const origin = new URL(rawOrigin)
    if ((origin.protocol !== 'https:' && origin.protocol !== 'http:') || !origin.host) return null
    return origin
  } catch {
    return null
  }
}

function trustedHostEntries(): string[] {
  return (process.env.CSRF_TRUSTED_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => Boolean(entry) && !entry.startsWith('.'))
}

function originOwnsDeployment(origin: URL, requestOrigin: string): boolean {
  if (origin.origin.toLowerCase() === requestOrigin.toLowerCase()) return true
  if (origin.protocol !== 'https:') return false
  return trustedHostEntries().includes(origin.host.toLowerCase())
}

function applyResponseSecurityHeaders(response: NextResponse, csp: string): NextResponse {
  response.headers.set('Content-Security-Policy', csp)
  const frameOptions = frameOptionsForAncestors()
  if (frameOptions) response.headers.set('X-Frame-Options', frameOptions)
  else response.headers.delete('X-Frame-Options')
  return response
}

function blockedResponse(csp: string): NextResponse {
  const response = NextResponse.json(
    { error: 'This request was blocked for your protection. It did not come from Mudaala' },
    { status: 403 },
  )
  return applyResponseSecurityHeaders(response, csp)
}

async function rateLimitApiRequest(request: NextRequest, csp: string): Promise<NextResponse | null> {
  const decision = await evaluateApiRateLimit(
    {
      pathname: request.nextUrl.pathname,
      method: request.method,
      ip: getClientIp(request),
    },
    hit,
    (error) => error instanceof RateLimitUnavailableError,
  )
  if (!decision) return null

  const response = decision.status === 429
    ? NextResponse.json(
        { error: 'Too many requests. Please slow down and try again shortly.' },
        { status: 429, headers: { 'retry-after': String(decision.retryAfterSeconds) } },
      )
    : NextResponse.json(
        { error: 'Request protection is temporarily unavailable. Please try again shortly.' },
        { status: 503, headers: { 'retry-after': String(decision.retryAfterSeconds) } },
      )
  return applyResponseSecurityHeaders(response, csp)
}

export default async function proxy(request: NextRequest) {
  const nonce = randomBytes(16).toString('base64')
  const csp = buildContentSecurityPolicy(nonce)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  const { pathname } = request.nextUrl
  const rateLimitResponse = await rateLimitApiRequest(request, csp)
  if (rateLimitResponse) return rateLimitResponse

  if (pathname.startsWith('/api/') && !SAFE_METHODS.has(request.method)) {
    const rawOrigin = request.headers.get('origin')
    const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase()

    // Admin, advanced database-settings and moderator-appeal mutations are
    // browser-only surfaces. Unlike general server APIs, they must never
    // accept a credentialed mutation with a missing Origin header.
    if (rawOrigin === null && requiresExplicitOriginForMutation(pathname)) {
      return blockedResponse(csp)
    }

    if (rawOrigin !== null) {
      const origin = parseOrigin(rawOrigin)
      if (!origin || !originOwnsDeployment(origin, request.nextUrl.origin)) {
        return blockedResponse(csp)
      }
      if (fetchSite === 'cross-site' && !trustedHostEntries().includes(origin.host.toLowerCase())) {
        return blockedResponse(csp)
      }
    } else if (fetchSite === 'cross-site') {
      return blockedResponse(csp)
    }
  }

  requestHeaders.set('x-mudaala-path', pathname)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  return applyResponseSecurityHeaders(response, csp)
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)',
    '/api/:path*',
  ],
}
