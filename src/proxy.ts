// Next.js proxy (the layer formerly known as middleware).
//
// Security responsibilities:
// 1. Generate a per-request CSP nonce and forward the policy to Next.js so
//    framework-generated scripts receive the nonce without unsafe-inline.
// 2. Enforce the same-origin / exact trusted-preview Origin boundary for writes.
// 3. Stamp the request path for public listing/shop not-found boundaries.

import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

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

function contentSecurityPolicy(nonce: string): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", 'https://telegram.org']
  if (process.env.NODE_ENV !== 'production') scriptSrc.push("'unsafe-eval'")

  const frameAncestors = process.env.FRAME_ANCESTORS ?? "'self'"
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    `frame-ancestors ${frameAncestors}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

function blockedResponse(csp: string): NextResponse {
  const response = NextResponse.json(
    { error: 'This request was blocked for your protection. It did not come from Mudaala' },
    { status: 403 },
  )
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export default function proxy(request: NextRequest) {
  const nonce = randomBytes(16).toString('base64')
  const csp = contentSecurityPolicy(nonce)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  const { pathname } = request.nextUrl
  if (pathname.startsWith('/api/') && !SAFE_METHODS.has(request.method)) {
    const rawOrigin = request.headers.get('origin')
    const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase()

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
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)',
    '/api/:path*',
  ],
}
