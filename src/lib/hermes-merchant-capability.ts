import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto'

const AAD = Buffer.from('mudaala-hermes-merchant-capability:v1')
const TOKEN_TTL_SECONDS = 15 * 60
const TASK_TOKEN_TTL_SECONDS = 30 * 60

type PeriodDays = 7 | 28 | 90
type MerchantAnalyticsClaims = {
  v: 1
  scope: 'merchant_analytics:read'
  sub: string
  periodDays: PeriodDays
  exp: number
  jti: string
}
type MerchantTaskClaims = {
  v: 1
  scope: 'merchant_task:read'
  sub: string
  taskId: string
  exp: number
}
type SupplierRestockClaims = {
  v: 1
  scope: 'supplier_restock:read'
  sub: string
  exp: number
  jti: string
}
export type VerifiedMerchantAnalyticsCapability = MerchantAnalyticsClaims
export type VerifiedSupplierRestockCapability = SupplierRestockClaims

function capabilityKey(): Buffer {
  const secret = process.env.HERMES_MERCHANT_CAPABILITY_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('HERMES_MERCHANT_CAPABILITY_SECRET must contain at least 32 bytes')
  }
  return createHash('sha256').update(secret, 'utf8').digest()
}

function seal(payload: MerchantAnalyticsClaims | MerchantTaskClaims | SupplierRestockClaims): string {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', capabilityKey(), nonce)
  cipher.setAAD(AAD)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()
  return ['v1', nonce.toString('base64url'), encrypted.toString('base64url'), tag.toString('base64url')].join('.')
}

function open(token: string): unknown | null {
  if (typeof token !== 'string' || token.length < 40 || token.length > 4096) return null
  const [version, noncePart, encryptedPart, tagPart, extra] = token.split('.')
  if (version !== 'v1' || !noncePart || !encryptedPart || !tagPart || extra !== undefined) return null
  try {
    const nonce = Buffer.from(noncePart, 'base64url')
    const encrypted = Buffer.from(encryptedPart, 'base64url')
    const tag = Buffer.from(tagPart, 'base64url')
    if (nonce.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null
    const decipher = createDecipheriv('aes-256-gcm', capabilityKey(), nonce)
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
    return JSON.parse(plaintext) as unknown
  } catch {
    return null
  }
}

export function createMerchantAnalyticsCapability(userId: string, periodDays: PeriodDays): string {
  const now = Math.floor(Date.now() / 1000)
  return seal({
    v: 1,
    scope: 'merchant_analytics:read',
    sub: userId,
    periodDays,
    exp: now + TOKEN_TTL_SECONDS,
    jti: randomBytes(16).toString('hex'),
  })
}

export function verifyMerchantAnalyticsCapability(token: string): VerifiedMerchantAnalyticsCapability | null {
  const value = open(token)
  if (!value || typeof value !== 'object') return null
  const claims = value as Partial<MerchantAnalyticsClaims>
  if (
    claims.v !== 1 ||
    claims.scope !== 'merchant_analytics:read' ||
    typeof claims.sub !== 'string' || !claims.sub ||
    ![7, 28, 90].includes(claims.periodDays as number) ||
    typeof claims.exp !== 'number' || !Number.isSafeInteger(claims.exp) ||
    claims.exp <= Math.floor(Date.now() / 1000) ||
    typeof claims.jti !== 'string' || !/^[a-f0-9]{32}$/.test(claims.jti)
  ) return null
  return claims as VerifiedMerchantAnalyticsCapability
}

export function createSupplierRestockCapability(userId: string): string {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 128) {
    throw new Error('A valid signed-in retailer is required')
  }
  return seal({
    v: 1,
    scope: 'supplier_restock:read',
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
    jti: randomBytes(16).toString('hex'),
  })
}

export function verifySupplierRestockCapability(token: string): VerifiedSupplierRestockCapability | null {
  const value = open(token)
  if (!value || typeof value !== 'object') return null
  const claims = value as Partial<SupplierRestockClaims>
  if (
    claims.v !== 1 ||
    claims.scope !== 'supplier_restock:read' ||
    typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128 ||
    typeof claims.exp !== 'number' || !Number.isSafeInteger(claims.exp) ||
    claims.exp <= Math.floor(Date.now() / 1000) ||
    typeof claims.jti !== 'string' || !/^[a-f0-9]{32}$/.test(claims.jti)
  ) return null
  return claims as VerifiedSupplierRestockCapability
}

export function createMerchantTaskAccessCapability(userId: string, taskId: string): string {
  if (!/^task-[0-9a-f]{16}$/.test(taskId)) throw new Error('Invalid Hermes task id')
  return seal({
    v: 1,
    scope: 'merchant_task:read',
    sub: userId,
    taskId,
    exp: Math.floor(Date.now() / 1000) + TASK_TOKEN_TTL_SECONDS,
  })
}

export function verifyMerchantTaskAccessCapability(token: string, userId: string, taskId: string): boolean {
  const value = open(token)
  if (!value || typeof value !== 'object') return false
  const claims = value as Partial<MerchantTaskClaims>
  return claims.v === 1 &&
    claims.scope === 'merchant_task:read' &&
    claims.sub === userId &&
    claims.taskId === taskId &&
    typeof claims.exp === 'number' &&
    Number.isSafeInteger(claims.exp) &&
    claims.exp > Math.floor(Date.now() / 1000)
}
