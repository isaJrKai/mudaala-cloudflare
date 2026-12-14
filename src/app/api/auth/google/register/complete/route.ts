import { cookies } from 'next/headers'
import { ApiError, jsonOk, parseBody, route } from '@/lib/api'
import { createSession, getSessionUser, hashPassword, setSessionCookie, toPublicUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { googleRegisterSchema, normalizePhone, countryPhoneMessage } from '@/lib/validation'
import { secureRandomToken, sha256Hex, hasSameRequestOrigin } from '@/lib/google-oidc'
import { hit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { TERMS_VERSION } from '@/lib/constants'
import { bearerAuthEnabled } from '@/lib/env-flags'
import { isAdminUser } from '@/lib/admin'
import { auditActorRef } from '@/lib/audit'
import type { User } from '@prisma/client'

function clearSignupCookie(cookieStore: Awaited<ReturnType<typeof cookies>>) {
  cookieStore.set('mudaala_google_signup', '', {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api/auth/google/register/complete',
    maxAge: 0,
  })
}

export async function POST(request: Request) {
  return route(async () => {
    if (!hasSameRequestOrigin(request)) {
      throw new ApiError(403, 'This registration must be completed from the Mudaala website')
    }
    // A pending signup must never replace a session established in another tab
    // or through another sign-in method after the Google callback completed.
    if (await getSessionUser()) {
      throw new ApiError(409, 'Sign out of your current Mudaala account before completing another registration')
    }

    const ipLimit = await hit(`google-register-complete:ip:${getClientIp(request)}`, 5, 60 * 60 * 1000)
    if (!ipLimit.ok) {
      throw new ApiError(429, 'Too many registration attempts. Please try again later')
    }

    const data = await parseBody(request, googleRegisterSchema)
    if (!data.acceptTerms) {
      throw new ApiError(400, 'Please confirm you are 18 or older and accept the Terms and Privacy Policy', {
        acceptTerms: 'Confirm you are 18+ and accept the Terms and Privacy Policy',
      })
    }

    const phone = normalizePhone(data.phone, 'UG')
    if (!phone) {
      throw new ApiError(400, countryPhoneMessage('UG'), {
        phone: countryPhoneMessage('UG'),
      })
    }

    const cookieStore = await cookies()
    const rawToken = cookieStore.get('mudaala_google_signup')?.value ?? ''
    if (!/^[a-f0-9]{64}$/.test(rawToken)) {
      clearSignupCookie(cookieStore)
      throw new ApiError(401, 'Your Google registration has expired. Start again')
    }

    const now = new Date()
    const tokenHash = await sha256Hex(rawToken)
    const draft = await db.googleSignupDraft.findUnique({ where: { tokenHash } })
    if (!draft || draft.usedAt || draft.expiresAt <= now) {
      clearSignupCookie(cookieStore)
      throw new ApiError(401, 'Your Google registration has expired. Start again')
    }

    const existingPhone = await db.user.findUnique({ where: { phone }, select: { id: true } })
    if (existingPhone) {
      throw new ApiError(409, 'An account with this phone number already exists. Sign in to that account and link Google in Settings.', {
        phone: 'Phone number already registered. Sign in to your existing account instead.',
      })
    }

    let user: User
    try {
      user = await db.$transaction(async (tx) => {
        // The completion token can create at most one account, even if two
        // requests race or the browser retries the final submission.
        const claimed = await tx.googleSignupDraft.updateMany({
          where: {
            id: draft.id,
            tokenHash,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        })
        if (claimed.count !== 1) {
          throw new ApiError(409, 'This Google registration has already been completed. Sign in instead')
        }

        // passwordHash remains populated for compatibility with the existing
        // account model, but the random secret is never shown or returned. The
        // person signs in with Google; they can set a password later via SMS
        // recovery if they choose to add one.
        const created = await tx.user.create({
          data: {
            name: data.name,
            phone,
            country: 'UG',
            passwordHash: await hashPassword(secureRandomToken()),
            termsAcceptedAt: now,
            termsVersion: TERMS_VERSION,
          },
        })
        await tx.googleIdentity.create({
          data: {
            userId: created.id,
            provider: 'google',
            providerSub: draft.googleSub,
            email: draft.email,
            emailVerified: true,
          },
        })
        await tx.auditLog.create({
          data: {
            actorRef: await auditActorRef(tx, created.id),
            action: 'GOOGLE_SIGNUP',
            targetType: 'USER',
            targetId: created.id,
          },
        })
        // The identity is now durably linked; remove the temporary email,
        // subject and token digest in the same transaction.
        await tx.googleSignupDraft.delete({ where: { id: draft.id } })
        return created
      })
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const phoneNowExists = await db.user.findUnique({ where: { phone }, select: { id: true } })
        if (phoneNowExists) {
          throw new ApiError(409, 'An account with this phone number already exists. Sign in to that account and link Google in Settings.', {
            phone: 'Phone number already registered. Sign in to your existing account instead.',
          })
        }
        throw new ApiError(409, 'This Google account has already been registered. Sign in with Google instead')
      }
      throw error
    }

    const session = await createSession(user.id, 'GOOGLE')
    await setSessionCookie(session.token, session.expiresAt)
    clearSignupCookie(cookieStore)

    return jsonOk({
      ok: true,
      user: { ...toPublicUser(user), isAdmin: isAdminUser(user), googleLinked: true },
      ...(bearerAuthEnabled() ? { sessionToken: session.token } : {}),
    }, 201)
  })
}
