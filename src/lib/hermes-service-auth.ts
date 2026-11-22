import { NextRequest } from 'next/server'

const encoder = new TextEncoder()
const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

function constantTimeHexEqual(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false
  let mismatch = 0
  for (let index = 0; index < 64; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return mismatch === 0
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

/** Authenticates read-only Hermes operational aggregate requests. */
export async function isAuthorisedHermesRead(request: NextRequest): Promise<boolean> {
  const caller = request.headers.get('x-mudaala-hermes-caller') ?? ''
  const secretId = request.headers.get('x-mudaala-hermes-secret-id') ?? ''
  const timestamp = request.headers.get('x-mudaala-hermes-timestamp') ?? ''
  const signature = request.headers.get('x-mudaala-hermes-signature') ?? ''
  const expectedCaller = process.env.MUDAALA_HERMES_TOOL_CALLER_ID ?? ''
  const expectedSecretId = process.env.MUDAALA_HERMES_TOOL_SECRET_ID ?? ''
  const secret = process.env.MUDAALA_HERMES_TOOL_SECRET ?? ''

  if (!expectedCaller || !expectedSecretId || !secret) return false
  if (caller !== expectedCaller || secretId !== expectedSecretId) return false
  if (!/^\d{1,13}$/.test(timestamp)) return false
  const seconds = Number(timestamp)
  if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 90) return false

  const canonical = [caller, secretId, 'GET', request.nextUrl.pathname, timestamp, EMPTY_BODY_SHA256].join('\n')
  return constantTimeHexEqual(signature, await hmacSha256(secret, canonical))
}
