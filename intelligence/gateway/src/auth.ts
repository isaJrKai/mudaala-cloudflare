/**
 * Intelligence gateway — HMAC service authentication and caller registry.
 *
 * Scheme (ADR-0002): each caller has a caller id, secret id and shared secret
 * (stored in worker secrets, never Git). The signature authenticates the body:
 *
 *   canonical  = callerId \n secretId \n METHOD \n /path \n timestampSeconds \n nonce \n sha256Hex(body)
 *   signature  = hex(HMAC-SHA256(secret, canonical))
 *
 * Headers: x-mudaala-caller, x-mudaala-secret-id, x-mudaala-timestamp,
 * x-mudaala-nonce, x-mudaala-signature (and optional x-mudaala-trace-id).
 *
 * Failure modes are stable error codes (see contracts/envelope.ts):
 * AUTH_MISSING, AUTH_BAD_SIGNATURE, AUTH_REPLAY, AUTH_CLOCK_SKEW, SCOPE_DENIED.
 * The nonce replay cache and per-caller rate limits live in the limiter DO.
 */

export interface CallerConfig {
  callerId: string
  secretId: string
  secret: string
  scopes: string[]
  /** Requests per minute; bounded by the DO limiter. */
  rateLimitPerMinute: number
  enabled: boolean
}

export type AuthFailureCode =
  | 'AUTH_MISSING'
  | 'AUTH_BAD_SIGNATURE'
  | 'AUTH_REPLAY'
  | 'AUTH_CLOCK_SKEW'
  | 'SCOPE_DENIED'

export interface AuthSuccess {
  ok: true
  caller: CallerConfig
  nonce: string
}

export interface AuthFailure {
  ok: false
  code: AuthFailureCode
  message: string
}

export const CLOCK_SKEW_SECONDS = 90

/**
 * Header value hardening. Values are validated before any use as a storage
 * key, log field or canonical-string component:
 * - callerId ≤ 20 chars: it becomes part of a Durable Object shard name
 *   (`n:<callerId>:<nonce>`, ≤ 64 chars total — the idFromName limit).
 * - nonce ≤ 40 chars / safe charset: same shard-name budget plus rejection
 *   of header-injection and log-forging values.
 * - timestamp: plain digits only; signature: 64 hex chars only.
 */
export const CALLER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,19}$/
export const NONCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@:-]{1,39}$/
const TIMESTAMP_PATTERN = /^\d{1,13}$/
const SIGNATURE_PATTERN = /^[0-9a-fA-F]{64}$/

const AUTH_HEADER_NAMES = [
  'x-mudaala-caller',
  'x-mudaala-secret-id',
  'x-mudaala-timestamp',
  'x-mudaala-nonce',
  'x-mudaala-signature',
] as const

/** SHA-256 hex of a byte array (WebCrypto). */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** HMAC-SHA256 over the canonical string (WebCrypto, constant-time via compare below). */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret) as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(message) as BufferSource)
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Constant-time equality for two same-length hex strings. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function buildCanonicalString(parts: {
  callerId: string
  secretId: string
  method: string
  path: string
  timestamp: string
  nonce: string
  bodyHash: string
}): string {
  return [parts.callerId, parts.secretId, parts.method, parts.path, parts.timestamp, parts.nonce, parts.bodyHash].join('\n')
}

/** Client-side signing helper — the commerce-plane client mirrors this exactly (golden test vector in auth.test.ts). */
export async function signRequest(parts: {
  secret: string
  callerId: string
  secretId: string
  method: string
  path: string
  timestamp: string
  body: string
  nonce: string
}): Promise<{ signature: string; bodyHash: string; headers: Record<string, string> }> {
  const bodyHash = await sha256Hex(new TextEncoder().encode(parts.body))
  const canonical = buildCanonicalString({
    callerId: parts.callerId,
    secretId: parts.secretId,
    method: parts.method,
    path: parts.path,
    timestamp: parts.timestamp,
    nonce: parts.nonce,
    bodyHash,
  })
  const signature = await hmacSha256Hex(parts.secret, canonical)
  return {
    signature,
    bodyHash,
    headers: {
      'x-mudaala-caller': parts.callerId,
      'x-mudaala-secret-id': parts.secretId,
      'x-mudaala-timestamp': parts.timestamp,
      'x-mudaala-nonce': parts.nonce,
      'x-mudaala-signature': signature,
    },
  }
}

export interface VerifyInput {
  request: Request
  /** Exact request body bytes — the hash is computed over bytes, so no
   * text decode/re-encode drift can affect the signature. */
  bodyBytes: Uint8Array
  /** Registry keyed by callerId. */
  callers: Map<string, CallerConfig>
  /** Seconds; injected for tests. */
  nowSeconds: number
}

export async function verifyServiceAuth(input: VerifyInput): Promise<AuthSuccess | AuthFailure> {
  const headers = input.request.headers
  const missing = AUTH_HEADER_NAMES.filter((name) => !headers.get(name))
  if (missing.length > 0) {
    return { ok: false, code: 'AUTH_MISSING', message: `missing auth headers: ${missing.join(', ')}` }
  }
  const callerId = headers.get('x-mudaala-caller')!
  const secretId = headers.get('x-mudaala-secret-id')!
  const timestamp = headers.get('x-mudaala-timestamp')!
  const nonce = headers.get('x-mudaala-nonce')!
  const signature = headers.get('x-mudaala-signature')!

  // Malformed values are rejected exactly like missing ones (fail-closed),
  // without echoing the value back (no header/log injection surface).
  const malformed =
    !CALLER_ID_PATTERN.test(callerId) ||
    !CALLER_ID_PATTERN.test(secretId) ||
    !TIMESTAMP_PATTERN.test(timestamp) ||
    !NONCE_PATTERN.test(nonce) ||
    !SIGNATURE_PATTERN.test(signature)
  if (malformed) {
    return { ok: false, code: 'AUTH_MISSING', message: 'malformed auth headers' }
  }

  const caller = input.callers.get(callerId)
  if (!caller || !caller.enabled) {
    return { ok: false, code: 'AUTH_BAD_SIGNATURE', message: 'unknown or disabled caller' }
  }
  if (caller.secretId !== secretId) {
    return { ok: false, code: 'AUTH_BAD_SIGNATURE', message: 'secret id mismatch' }
  }

  const ts = Number.parseInt(timestamp, 10)
  if (!Number.isFinite(ts)) {
    return { ok: false, code: 'AUTH_CLOCK_SKEW', message: 'timestamp not an integer' }
  }
  if (Math.abs(input.nowSeconds - ts) > CLOCK_SKEW_SECONDS) {
    return { ok: false, code: 'AUTH_CLOCK_SKEW', message: 'timestamp outside the ±90s window' }
  }

  const url = new URL(input.request.url)
  const bodyHash = await sha256Hex(input.bodyBytes)
  const canonical = buildCanonicalString({
    callerId,
    secretId,
    method: input.request.method,
    path: url.pathname,
    timestamp,
    nonce,
    bodyHash,
  })
  const expected = await hmacSha256Hex(caller.secret, canonical)
  if (!timingSafeEqualHex(expected, signature.toLowerCase())) {
    return { ok: false, code: 'AUTH_BAD_SIGNATURE', message: 'signature mismatch' }
  }

  return { ok: true, caller, nonce }
}

export function scopeAllowed(caller: CallerConfig, requiredScope: string): boolean {
  return caller.scopes.includes(requiredScope)
}

/**
 * Caller registry from the INTELLIGENCE_CALLERS env var (JSON map keyed by
 * callerId). Secrets themselves come from wrangler secrets; in this registry
 * the value IS the secret reference the operator provisioned. Format:
 * { "<callerId>": { "secretId": "...", "secret": "...", "scopes": ["search:rank"],
 *   "rateLimitPerMinute": 120, "enabled": true } }
 */
export function parseCallerRegistry(json: string | undefined): Map<string, CallerConfig> {
  const registry = new Map<string, CallerConfig>()
  if (!json) return registry
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('INTELLIGENCE_CALLERS is not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('INTELLIGENCE_CALLERS must be a JSON object')
  }
  for (const [callerId, raw] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof raw !== 'object' || raw === null) continue
    // Caller ids become DO shard names and log fields: enforce the safe shape.
    if (!CALLER_ID_PATTERN.test(callerId)) {
      throw new Error(`caller id ${callerId} must match the safe caller-id pattern (≤20 chars)`)
    }
    const value = raw as Record<string, unknown>
    if (typeof value.secretId !== 'string' || typeof value.secret !== 'string') {
      throw new Error(`caller ${callerId} is missing secretId/secret`)
    }
    registry.set(callerId, {
      callerId,
      secretId: value.secretId,
      secret: value.secret,
      scopes: Array.isArray(value.scopes) ? (value.scopes as string[]) : [],
      rateLimitPerMinute: typeof value.rateLimitPerMinute === 'number' ? value.rateLimitPerMinute : 60,
      enabled: value.enabled !== false,
    })
  }
  return registry
}
