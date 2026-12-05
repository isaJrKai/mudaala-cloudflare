// Mudaala - authentication & session management.
// scrypt (node:crypto) for password hashing - no extra dependencies.
// Session credentials are random bearer tokens. During the rollback-compatible
// first phase, PostgreSQL stores a SHA-256 digest alongside the legacy raw ID.
// A later hash-only cutover removes raw IDs after old-Worker rollback is retired.
// The raw token is also returned only through the client cookie (or the explicitly
// enabled preview Bearer compatibility channel).
//
// DUAL TRANSPORT (why two ways to send the same token):
// The preview/sandbox UI can run inside a cross-origin iframe. Browsers drop
// SameSite=Lax cookies there, and SameSite=None cookies require HTTPS+Secure -
// which plain-http sandboxes cannot use either. So the token can ALSO travel
// in the Authorization: Bearer header.
//
// BUT the Bearer channel is an opt-in compatibility feature, not a right:
// ALLOW_BEARER_AUTH=true (or the legacy AUTH_BEARER_FALLBACK=1) turns it on
// (dev, preview, sandbox). Production sets nothing and gets the httpOnly
// cookie ONLY.

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { db } from '@/lib/db'
import { bearerAuthEnabled } from '@/lib/env-flags'
import { hashSessionToken, isLegacySessionToken } from '@/lib/session-token'
import type { User } from '@prisma/client'

const SESSION_COOKIE = 'mudaala_session'
const SESSION_DAYS = 30

function derivePasswordKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => {
      if (error) reject(error)
      else resolve(key as Buffer)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const hash = await derivePasswordKey(password, salt)
  return `${salt}:${hash.toString('hex')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) return false
  const candidate = await derivePasswordKey(password, salt)
  const expected = Buffer.from(hash, 'hex')
  if (candidate.length !== expected.length) return false
  return timingSafeEqual(candidate, expected)
}

export async function createSession(userId: string, authMethod: 'PASSWORD' | 'GOOGLE' = 'PASSWORD'): Promise<{ token: string; expiresAt: Date }> {
  const account = await db.user.findUnique({ where: { id: userId }, select: { suspendedAt: true } })
  if (!account || account.suspendedAt) throw new Error('This Mudaala account is currently restricted')
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  await db.session.create({ data: { id: token, tokenHash: hashSessionToken(token), userId, authMethod, expiresAt } })
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } })
  return { token, expiresAt }
}

function isLocalHost(host: string | null | undefined): boolean {
  if (!host) return true
  const name = host.split(':')[0]!.toLowerCase()
  return name === 'localhost' || name === '127.0.0.1' || name === '0.0.0.0' || name === '[::1]' || name.endsWith('.local')
}

function isApprovedCrossSitePreviewHost(host: string | null | undefined): boolean {
  if (!host) return false
  const normalized = host.trim().toLowerCase().replace(/:\d+$/, '')
  const allowed = (process.env.SESSION_COOKIE_CROSS_SITE_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/:\d+$/, ''))
    .filter(Boolean)
  return allowed.includes(normalized)
}

// Production storefronts default to SameSite=Lax. Only exact preview hosts
// explicitly allowlisted by deployment configuration retain None for iframe
// compatibility; wildcard/shared-host suffixes are deliberately unsupported.
export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const [store, hdrs] = await Promise.all([cookies(), headers()])
  const host = hdrs.get('host')
  const local = isLocalHost(host)
  const crossSitePreview = !local && isApprovedCrossSitePreviewHost(host)
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: crossSitePreview ? 'none' : 'lax',
    path: '/',
    expires: expiresAt,
    secure: !local,
  })
}

export async function clearSessionCookie(): Promise<void> {
  const [store, hdrs] = await Promise.all([cookies(), headers()])
  const host = hdrs.get('host')
  const local = isLocalHost(host)
  const crossSitePreview = !local && isApprovedCrossSitePreviewHost(host)
  store.set(SESSION_COOKIE, '', {
    httpOnly: true,
    path: '/',
    maxAge: 0,
    sameSite: crossSitePreview ? 'none' : 'lax',
    secure: !local,
  })
}

function extractBearerToken(header: string | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1]!.trim() : null
}

/** Token from the current request, used by logout to revoke this session. */
export async function getCurrentSessionToken(): Promise<string | null> {
  const [store, hdrs] = await Promise.all([cookies(), headers()])
  return store.get(SESSION_COOKIE)?.value ??
    (bearerAuthEnabled() ? extractBearerToken(hdrs.get('authorization')) : null)
}

/**
 * Resolve the current request's credential during the rollback-compatible
 * first phase of session hashing. New sessions dual-write the raw id (so the
 * previous Worker can still resolve it) and a unique token digest. Existing
 * raw-id sessions gain tokenHash lazily without changing their primary key.
 */
export async function getCurrentSessionRecord() {
  const token = await getCurrentSessionToken()
  if (!token) return null

  const tokenHash = hashSessionToken(token)
  let session = await db.session.findUnique({ where: { tokenHash }, include: { user: true } })

  // Only the original random 32-byte lowercase token format can take the
  // legacy path. A sha256: digest string is never accepted as a bearer token.
  if (!session && isLegacySessionToken(token)) {
    const legacy = await db.session.findFirst({
      where: { id: token, tokenHash: null },
      select: { id: true },
    })
    if (legacy) {
      // updateMany is conditional so concurrent requests converge on one
      // digest write. The primary key stays raw for old-Worker rollback.
      await db.session.updateMany({
        where: { id: token, tokenHash: null },
        data: { tokenHash },
      })
      // Re-read only by digest. If logout won the race and deleted the row,
      // this returns null rather than falling back to a revoked raw session.
      session = await db.session.findUnique({ where: { tokenHash }, include: { user: true } })
    }
  }

  if (!session) return null
  if (session.expiresAt.getTime() < Date.now() || session.user.suspendedAt) {
    await db.session.delete({ where: { id: session.id } }).catch(() => undefined)
    return null
  }
  return session
}

export async function getSessionUser(): Promise<User | null> {
  const session = await getCurrentSessionRecord()
  return session?.user ?? null
}

interface PublicUser {
  id: string
  name: string
  phone: string
  country: string
  createdAt: string
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    country: user.country,
    createdAt: user.createdAt.toISOString(),
  }
}
