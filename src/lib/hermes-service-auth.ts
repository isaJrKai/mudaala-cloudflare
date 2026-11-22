import { NextRequest } from 'next/server'
import { hit as consumeReplayKey } from '@/lib/rate-limit'

const encoder = new TextEncoder()
const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const NONCE_TTL_MS = 180_000

function constantTimeHexEqual(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false
  let mismatch = 0
  for (let index = 0; index < 64; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return mismatch === 0
}

async function sha256Hex(value: Uint8Array): Promise<string> {
  const bytes = new Uint8Array(value.byteLength)
  bytes.set(value)
  const digest = await crypto.subtle.digest('SHA-256', bytes.buffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Verifies signed internal Hermes requests. The signature binds caller,
 * method, exact path, timestamp, nonce and raw request-body hash. Nonces are
 * consumed by the shared Durable Object guard; a replay or guard outage fails closed.
 */
export async function isAuthorisedHermesRequest(
  request: NextRequest,
  bodyBytes: Uint8Array = new Uint8Array(0),
  consumeNonce: typeof consumeReplayKey = consumeReplayKey,
): Promise<boolean> {
  const caller = request.headers.get('x-mudaala-hermes-caller') ?? ''
  const secretId = request.headers.get('x-mudaala-hermes-secret-id') ?? ''
  const timestamp = request.headers.get('x-mudaala-hermes-timestamp') ?? ''
  const nonce = request.headers.get('x-mudaala-hermes-nonce') ?? ''
  const signature = request.headers.get('x-mudaala-hermes-signature') ?? ''
  const expectedCaller = process.env.MUDAALA_HERMES_TOOL_CALLER_ID ?? ''
  const expectedSecretId = process.env.MUDAALA_HERMES_TOOL_SECRET_ID ?? ''
  const secret = process.env.MUDAALA_HERMES_TOOL_SECRET ?? ''

  if (!expectedCaller || !expectedSecretId || !secret) return false
  if (caller !== expectedCaller || secretId !== expectedSecretId) return false
  if (!/^\d{1,13}$/.test(timestamp) || !/^[a-f0-9]{32}$/.test(nonce)) return false
  const seconds = Number(timestamp)
  if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 90) return false

  const bodyHash = bodyBytes.length === 0 ? EMPTY_BODY_SHA256 : await sha256Hex(bodyBytes)
  const canonical = [caller, secretId, request.method.toUpperCase(), request.nextUrl.pathname, timestamp, nonce, bodyHash].join('\n')
  if (!constantTimeHexEqual(signature, await hmacSha256(secret, canonical))) return false

  try {
    const consumed = await consumeNonce(`hermes:nonce:${caller}:${nonce}`, 1, NONCE_TTL_MS)
    return consumed.ok
  } catch {
    return false
  }
}

/** Compatibility helper for the existing signed GET health/overview tools. */
export function isAuthorisedHermesRead(
  request: NextRequest,
  consumeNonce: typeof consumeReplayKey = consumeReplayKey,
): Promise<boolean> {
  return isAuthorisedHermesRequest(request, new Uint8Array(0), consumeNonce)
}
