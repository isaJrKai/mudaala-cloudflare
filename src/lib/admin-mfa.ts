import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

export const ADMIN_MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000
export const ADMIN_MFA_SESSION_TTL_MS = 60 * 60 * 1000
export const ADMIN_MFA_RECOVERY_CODE_COUNT = 10
const ISSUER = 'Mudaala'
const TOTP_STEP_MS = 30_000

function base32Encode(input: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of input) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31]
  return output
}

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const normalized = input.toUpperCase().replace(/=+$/g, '').replace(/\s/g, '')
  let bits = 0
  let value = 0
  const output: number[] = []
  for (const character of normalized) {
    const digit = alphabet.indexOf(character)
    if (digit < 0) throw new Error('Invalid authenticator secret')
    value = (value << 5) | digit
    bits += 5
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(output)
}

function safeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function totpForCounter(secret: string, counter: number): string {
  const key = base32Decode(secret)
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', key).update(message).digest()
  const offset = digest[digest.length - 1]! & 0x0f
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff)
  return String(binary % 1_000_000).padStart(6, '0')
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

export function matchingTotpCounter(secret: string, code: string, now = Date.now(), window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null
  const current = Math.floor(now / TOTP_STEP_MS)
  for (let drift = -window; drift <= window; drift += 1) {
    const counter = current + drift
    if (counter < 0) continue
    if (safeEqualText(totpForCounter(secret, counter), code)) return counter
  }
  return null
}

export function createTotpCodeForTest(secret: string, now = Date.now()): string {
  return totpForCounter(secret, Math.floor(now / TOTP_STEP_MS))
}

export function createTotpUri(secret: string, accountLabel: string): string {
  const label = encodeURIComponent(`${ISSUER}:${accountLabel}`)
  const query = new URLSearchParams({
    secret,
    issuer: ISSUER,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  })
  return `otpauth://totp/${label}?${query.toString()}`
}

function encryptionKey(): Buffer {
  const master = process.env.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENC_KEY
  if (!master || !master.trim()) {
    throw new Error('The configured settings encryption key is unavailable for administrator MFA')
  }
  // Match the project's existing encrypted-settings key contract: derive a
  // fixed-width AES-256 key from the configured secret, with a unique context
  // string so MFA ciphertext cannot be confused with other stored settings.
  return createHmac('sha256', master)
    .update('mudaala:admin-mfa:secret-encryption:v1', 'utf8')
    .digest()
}

export function encryptTotpSecret(secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return [
    'v1',
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    ciphertext.toString('base64'),
  ].join(':')
}

export function decryptTotpSecret(value: string): string {
  const [version, iv, tag, ciphertext] = value.split(':')
  if (version !== 'v1' || !iv || !tag || !ciphertext) {
    throw new Error('Stored administrator MFA secret has an unsupported format')
  }
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

export function normalizeRecoveryCode(raw: string): string | null {
  const normalized = raw.trim().replace(/[\s-]/g, '').toUpperCase()
  return /^[A-F0-9]{32}$/.test(normalized) ? normalized : null
}

export function generateRecoveryCodes(): string[] {
  return Array.from({ length: ADMIN_MFA_RECOVERY_CODE_COUNT }, () => {
    const raw = randomBytes(16).toString('hex').toUpperCase()
    return raw.match(/.{1,8}/g)!.join('-')
  })
}

export function hashRecoveryCode(userId: string, raw: string): string {
  const normalized = normalizeRecoveryCode(raw)
  if (!normalized) throw new Error('Invalid recovery code')
  return createHash('sha256')
    .update('mudaala:admin-mfa-recovery:v1\\0', 'utf8')
    .update(userId, 'utf8')
    .update('\\0', 'utf8')
    .update(normalized, 'utf8')
    .digest('hex')
}

export function hashAdminMfaChallenge(token: string): string {
  return createHash('sha256')
    .update('mudaala:admin-mfa-challenge:v1\\0', 'utf8')
    .update(token, 'utf8')
    .digest('hex')
}

const CHALLENGE_COOKIE = 'mudaala_admin_mfa_challenge'

export async function setAdminMfaChallengeCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies()
  store.set(CHALLENGE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/admin-mfa',
    expires: expiresAt,
    maxAge: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  })
}

export async function getAdminMfaChallengeToken(): Promise<string | null> {
  const store = await cookies()
  return store.get(CHALLENGE_COOKIE)?.value ?? null
}

export async function clearAdminMfaChallengeCookie(): Promise<void> {
  const store = await cookies()
  store.set(CHALLENGE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/admin-mfa',
    maxAge: 0,
  })
}
