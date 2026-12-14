import { cookies } from 'next/headers'
import { ApiError, jsonOk, route } from '@/lib/api'
import { getSessionUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { secureRandomToken, sha256Hex, pkceChallenge, parseGoogleRedirectUri } from '@/lib/google-oidc'

const STATE_TTL_MS = 5 * 60 * 1000

export async function POST(request: Request) {
  return route(async () => {
    const ipLimit = await hit(`google-register:ip:${getClientIp(request)}`, 5, 60 * 60 * 1000)
    if (!ipLimit.ok) throw new ApiError(429, 'Too many Google registration attempts. Please try again later')

    // Do not replace or silently attach an identity to an active session.
    if (await getSessionUser()) {
      throw new ApiError(409, 'Sign out of your current Mudaala account before creating another account')
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
    const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim()
    if (!clientId || !redirectUri) {
      throw new ApiError(503, 'Google registration is not configured yet')
    }
    const redirect = parseGoogleRedirectUri(redirectUri)
    if (!redirect) throw new ApiError(503, 'Google callback URL must be a valid HTTPS Mudaala callback')
    if (request.headers.get('origin') !== redirect.origin) {
      throw new ApiError(403, 'Start Google registration from the Mudaala website')
    }

    const now = new Date()
    const state = secureRandomToken()
    const nonce = secureRandomToken()
    const codeVerifier = secureRandomToken()
    const stateHash = await sha256Hex(state)
    await db.googleOAuthState.deleteMany({ where: { expiresAt: { lt: now } } })
    await db.googleSignupDraft.deleteMany({ where: { expiresAt: { lt: now } } })
    await db.googleOAuthState.create({
      data: {
        userId: null,
        purpose: 'REGISTER',
        stateHash,
        nonceHash: await sha256Hex(nonce),
        expiresAt: new Date(now.getTime() + STATE_TTL_MS),
      },
    })

    // Bind the OAuth attempt to this browser and keep the PKCE verifier
    // server-only. The callback rejects a copied or cross-browser state URL.
    const cookieStore = await cookies()
    cookieStore.set('mudaala_google_login_state', stateHash + '.' + codeVerifier, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/auth/google/callback',
      maxAge: Math.floor(STATE_TTL_MS / 1000),
    })

    const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    authorization.searchParams.set('client_id', clientId)
    authorization.searchParams.set('redirect_uri', redirectUri)
    authorization.searchParams.set('response_type', 'code')
    authorization.searchParams.set('scope', 'openid email profile')
    authorization.searchParams.set('state', state)
    authorization.searchParams.set('nonce', nonce)
    authorization.searchParams.set('code_challenge', await pkceChallenge(codeVerifier))
    authorization.searchParams.set('code_challenge_method', 'S256')
    authorization.searchParams.set('prompt', 'select_account')
    return jsonOk({ authorizationUrl: authorization.toString() })
  })
}
