import { expect, test } from 'bun:test'
import { NextRequest } from 'next/server'
import { isAuthorisedHermesRead, isAuthorisedHermesRequest } from './hermes-service-auth'

const CALLER = 'nous-hermes'
const SECRET_ID = 'secret-v1'
const SECRET = 'test-only-shared-secret'
const NONCE = '0123456789abcdef0123456789abcdef'
const PATH = '/api/internal/hermes/overview'
const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

async function signature(timestamp: string, nonce: string): Promise<string> {
  const canonical = [CALLER, SECRET_ID, 'GET', PATH, timestamp, nonce, EMPTY_BODY_SHA256].join('\n')
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonical))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function signedRequest(nonce = NONCE) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signed = await signature(timestamp, nonce)
  return new NextRequest('https://mudaala.store' + PATH, {
    headers: {
      'x-mudaala-hermes-caller': CALLER,
      'x-mudaala-hermes-secret-id': SECRET_ID,
      'x-mudaala-hermes-timestamp': timestamp,
      'x-mudaala-hermes-nonce': nonce,
      'x-mudaala-hermes-signature': signed,
    },
  })
}

function setCredentials() {
  const previous = {
    caller: process.env.MUDAALA_HERMES_TOOL_CALLER_ID,
    secretId: process.env.MUDAALA_HERMES_TOOL_SECRET_ID,
    secret: process.env.MUDAALA_HERMES_TOOL_SECRET,
  }
  process.env.MUDAALA_HERMES_TOOL_CALLER_ID = CALLER
  process.env.MUDAALA_HERMES_TOOL_SECRET_ID = SECRET_ID
  process.env.MUDAALA_HERMES_TOOL_SECRET = SECRET
  return () => {
    if (previous.caller === undefined) delete process.env.MUDAALA_HERMES_TOOL_CALLER_ID
    else process.env.MUDAALA_HERMES_TOOL_CALLER_ID = previous.caller
    if (previous.secretId === undefined) delete process.env.MUDAALA_HERMES_TOOL_SECRET_ID
    else process.env.MUDAALA_HERMES_TOOL_SECRET_ID = previous.secretId
    if (previous.secret === undefined) delete process.env.MUDAALA_HERMES_TOOL_SECRET
    else process.env.MUDAALA_HERMES_TOOL_SECRET = previous.secret
  }
}

test('Hermes service auth signs and atomically consumes a caller-scoped nonce', async () => {
  const restore = setCredentials()
  const consumed: Array<{ key: string; max: number; windowMs: number }> = []
  try {
    const authorised = await isAuthorisedHermesRead(await signedRequest(), async (key, max, windowMs) => {
      consumed.push({ key, max, windowMs })
      return { ok: true, retryAfterSeconds: 0 }
    })
    expect(authorised).toBe(true)
    expect(consumed).toEqual([{
      key: `hermes:nonce:${CALLER}:${NONCE}`,
      max: 1,
      windowMs: 180_000,
    }])
  } finally {
    restore()
  }
})

test('Hermes service auth rejects a modified nonce before consuming it', async () => {
  const restore = setCredentials()
  let consumeCalls = 0
  try {
    const request = await signedRequest()
    request.headers.set('x-mudaala-hermes-nonce', 'fedcba9876543210fedcba9876543210')
    const authorised = await isAuthorisedHermesRead(request, async () => {
      consumeCalls++
      return { ok: true, retryAfterSeconds: 0 }
    })
    expect(authorised).toBe(false)
    expect(consumeCalls).toBe(0)
  } finally {
    restore()
  }
})

test('Hermes service auth rejects a nonce already consumed by another isolate', async () => {
  const restore = setCredentials()
  try {
    const authorised = await isAuthorisedHermesRead(await signedRequest(), async () => ({
      ok: false,
      retryAfterSeconds: 180,
    }))
    expect(authorised).toBe(false)
  } finally {
    restore()
  }
})


async function signedMerchantPost() {
  const path = '/api/internal/hermes/merchant-performance'
  const bodyText = JSON.stringify({ capability: 'v1.encrypted-merchant-grant' })
  const bodyBytes = new TextEncoder().encode(bodyText)
  const digest = await crypto.subtle.digest('SHA-256', bodyBytes)
  const bodyHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = 'abcdef0123456789abcdef0123456789'
  const canonical = [CALLER, SECRET_ID, 'POST', path, timestamp, nonce, bodyHash].join('\\n')
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signatureBytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonical))
  const signature = [...new Uint8Array(signatureBytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const request = new NextRequest('https://mudaala.store' + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mudaala-hermes-caller': CALLER,
      'x-mudaala-hermes-secret-id': SECRET_ID,
      'x-mudaala-hermes-timestamp': timestamp,
      'x-mudaala-hermes-nonce': nonce,
      'x-mudaala-hermes-signature': signature,
    },
    body: bodyText,
  })
  return { request, bodyBytes }
}

test('Hermes service auth verifies a signed POST and exact capability body', async () => {
  const restore = setCredentials()
  try {
    const { request, bodyBytes } = await signedMerchantPost()
    const authorised = await isAuthorisedHermesRequest(request, bodyBytes, async () => ({
      ok: true,
      retryAfterSeconds: 0,
    }))
    expect(authorised).toBe(true)
  } finally {
    restore()
  }
})

test('Hermes service auth rejects a changed POST body before consuming the nonce', async () => {
  const restore = setCredentials()
  let consumeCalls = 0
  try {
    const { request } = await signedMerchantPost()
    const tamperedBytes = new TextEncoder().encode(JSON.stringify({
      capability: 'v1.other-capability',
      owner_id: 'attacker-selected-owner',
    }))
    const authorised = await isAuthorisedHermesRequest(request, tamperedBytes, async () => {
      consumeCalls++
      return { ok: true, retryAfterSeconds: 0 }
    })
    expect(authorised).toBe(false)
    expect(consumeCalls).toBe(0)
  } finally {
    restore()
  }
})
