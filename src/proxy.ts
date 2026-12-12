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
  if (!request.nextUrl.pathname.startsWith('/api/') || request.method === 'OPTIONS') return null

  const ip = getClientIp(request)
  try {
    // A coarse per-IP budget covers every API route, including handlers that
    // have not yet received a route-specific budget. The per-route budget
    // limits a single endpoint while preserving stricter existing limits.
    const [globalVerdict, routeVerdict] = await Promise.all([
      hit(`api-global:ip:${ip}`, 1800, 60_000),
      hit(`api-route:ip:${ip}:${request.method}:${request.nextUrl.pathname}`, 300, 60_000),
    ])
    const denied = [globalVerdict, routeVerdict].filter((verdict) => !verdict.ok)
    if (denied.length === 0) return null

    const retryAfter = Math.max(...denied.map((verdict) => verdict.retryAfterSeconds))
    const response = NextResponse.json(
      { error: 'Too many requests. Please slow down and try again shortly.' },
      { status: 429, headers: { 'retry-after': String(retryAfter) } },
    )
    return applyResponseSecurityHeaders(response, csp)
  } catch (error) {
    if (!(error instanceof RateLimitUnavailableError)) throw error
    const response = NextResponse.json(
      { error: 'Request protection is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'retry-after': '30' } },
    )
    return applyResponseSecurityHeaders(response, csp)
  }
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
