import { route, jsonOk, jsonError, parseBody } from '@/lib/api'
import { loginSchema, phoneCandidates } from '@/lib/validation'
import { db } from '@/lib/db'
import { verifyPassword, createSession, setSessionCookie, clearSessionCookie, toPublicUser } from '@/lib/auth'
import { hit, clear, RATE_WINDOW_MS, LOGIN_FAIL_MAX, LOGIN_IP_MAX } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { bearerAuthEnabled } from '@/lib/env-flags'
import { isAdminUser } from '@/lib/admin'
import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { ADMIN_MFA_CHALLENGE_TTL_MS, hashAdminMfaChallenge, setAdminMfaChallengeCookie, clearAdminMfaChallengeCookie } from '@/lib/admin-mfa'

function tooMany(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { error: 'Too many attempts. Please wait about 15 minutes, then try again.' },
    { status: 429, headers: { 'retry-after': String(retryAfterSeconds) } },
  )
}

export async function POST(request: Request) {
  return route(async () => {
    const data = await parseBody(request, loginSchema)
    const ip = getClientIp(request)

    // Per-IP flood barrier: one machine hammering many phones.
    const ipVerdict = await hit(`login:ip:${ip}`, LOGIN_IP_MAX, RATE_WINDOW_MS)
    if (!ipVerdict.ok) return tooMany(ipVerdict.retryAfterSeconds)

    // A number may arrive in any dial format (07.., 2567.., +2567..) -
    // normalize before the lookup so users never have to re-state a format.
    const candidates = phoneCandidates(data.phone)

    // Per-phone lockout on repeated FAILURES: the 6th attempt on a locked
    // phone gets 429 even with the right password.
    for (const phone of candidates) {
      const verdict = await hit(`login:fail:${phone}`, LOGIN_FAIL_MAX, RATE_WINDOW_MS)
      if (!verdict.ok) return tooMany(verdict.retryAfterSeconds)
    }

    const user = candidates.length
      ? await db.user.findFirst({ where: { phone: { in: candidates } } })
      : null
    if (!user || !await verifyPassword(data.password, user.passwordHash)) {
      // Same message for unknown phone and wrong password - no account enumeration.
      return jsonError(401, 'Phone number or password is incorrect')
    }

    // Success clears the failure counters for every form of this phone.
    for (const phone of candidates) await clear(`login:fail:${phone}`)

    if (user.suspendedAt) {
      const reason = user.suspensionReason ? ` Reason: ${user.suspensionReason}` : ''
      const latestAppeal = await db.appealCase.findFirst({
        where: { ownerId: user.id, targetType: 'USER' },
        orderBy: { createdAt: 'desc' },
        select: { decision: true, decisionReason: true },
      })
      const appealResult = latestAppeal?.decision === 'UPHELD'
        ? ` Your latest appeal was reviewed and upheld. Decision: ${latestAppeal.decisionReason ?? 'The restriction remains in place.'}`
        : ''
      return jsonError(403, `This account is currently restricted.${reason}${appealResult} To appeal, open “Report a bug / Send feedback” and choose “Appeal”.`)
    }

    const admin = isAdminUser(user)
    if (admin) {
      const mfa = await db.adminMfa.findUnique({
        where: { userId: user.id },
        select: { enabledAt: true },
      })
      if (mfa?.enabledAt) {
        // A password is only the first factor. Do not issue a normal session
        // until the authenticator challenge has been completed.
        const challenge = randomBytes(32).toString('hex')
        const expiresAt = new Date(Date.now() + ADMIN_MFA_CHALLENGE_TTL_MS)
        // The unique userId constraint and upsert keep exactly one active
        // password challenge per administrator, even under concurrent logins.
        await db.adminMfaChallenge.upsert({
          where: { userId: user.id },
          create: { tokenHash: hashAdminMfaChallenge(challenge), userId: user.id, expiresAt },
          update: { tokenHash: hashAdminMfaChallenge(challenge), expiresAt, createdAt: new Date() },
        })
        await clearSessionCookie()
        await setAdminMfaChallengeCookie(challenge, expiresAt)
        return jsonOk({ adminMfaRequired: true })
      }
    }

    await clearAdminMfaChallengeCookie()
    const session = await createSession(user.id)
    await setSessionCookie(session.token, session.expiresAt)

    // Only issue a browser-persistent Bearer credential in explicitly enabled
    // compatibility deployments. Production defaults to the httpOnly cookie.
    const googleIdentity = await db.googleIdentity.findUnique({
      where: { userId_provider: { userId: user.id, provider: 'google' } },
      select: { id: true },
    })
    return jsonOk({
      user: { ...toPublicUser(user), isAdmin: admin, googleLinked: Boolean(googleIdentity) },
      ...(bearerAuthEnabled() ? { sessionToken: session.token } : {}),
    })
  })
}
