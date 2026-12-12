import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MAX_INLINE_MODERATION_BYTES,
  moderateImageUrlWithFallback,
  sanitizeModerationProviderMessage,
} from './image-moderation'
import { quarantineImageContentType } from './storage'

test('moderation provider diagnostics redact short-lived image capability URLs', () => {
  const message = sanitizeModerationProviderMessage(
    'Invalid image URL https://mudaala.store/api/moderation-image/secret.payload cannot be read',
  )
  assert.ok(message)
  assert.equal(message.includes('secret.payload'), false)
  assert.ok(message.includes('[redacted URL]'))
})

test('moderation provider diagnostics redact embedded image data URLs', () => {
  const message = sanitizeModerationProviderMessage(
    'Invalid data:image/png;base64,abcdefghijklmnopqrstuvwxyz0123456789+/= payload',
  )
  assert.ok(message)
  assert.equal(message.includes('abcdefghijklmnopqrstuvwxyz'), false)
  assert.ok(message.includes('[redacted image data]'))
})

test('moderation provider diagnostics bound provider messages and reject non-strings', () => {
  assert.equal(sanitizeModerationProviderMessage(null), undefined)
  assert.equal(sanitizeModerationProviderMessage('   '), undefined)
  assert.ok((sanitizeModerationProviderMessage('x'.repeat(600)) ?? '').length <= 240)
})

test('quarantine proxy MIME is derived only from allowed server-side image keys', () => {
  assert.equal(quarantineImageContentType('pending/user-123/photo.jpg'), 'image/jpeg')
  assert.equal(quarantineImageContentType('pending/user-123/photo.png'), 'image/png')
  assert.equal(quarantineImageContentType('pending/user-123/photo.webp'), 'image/webp')
  assert.equal(quarantineImageContentType('pending/user-123/photo.svg'), null)
  assert.equal(quarantineImageContentType('public/photo.png'), null)
  assert.equal(quarantineImageContentType('pending/user-123/../photo.png'), null)
})


test('small images fall back to inline moderation only for invalid_image_url', async () => {
  const submittedImages: string[] = []
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body))
    submittedImages.push(body.input[0].image_url.url)
    if (submittedImages.length === 1) {
      return new Response(JSON.stringify({
        error: { type: 'invalid_request_error', param: 'input' },
      }), { status: 400, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({
      results: [{ categories: { sexual: false, 'sexual/minors': false } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00])
  const result = await moderateImageUrlWithFallback(
    'https://mudaala.store/api/moderation-image/signed-token',
    bytes,
    'jpg',
    { apiKey: 'test-moderation-key', fetchImpl },
  )

  assert.deepEqual(result, { status: 'safe' })
  assert.equal(submittedImages.length, 2)
  assert.equal(submittedImages[0], 'https://mudaala.store/api/moderation-image/signed-token')
  assert.equal(submittedImages[1], 'data:image/jpeg;base64,/9j/AA==')
})

test('large images and unrelated provider failures never fall back inline', async () => {
  let calls = 0
  const invalidImageUrlFetch: typeof fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({
      error: { type: 'invalid_request_error', code: 'invalid_image_url', param: 'input' },
    }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  const large = new Uint8Array(MAX_INLINE_MODERATION_BYTES + 1)
  const largeResult = await moderateImageUrlWithFallback(
    'https://mudaala.store/api/moderation-image/signed-token',
    large,
    'jpg',
    { apiKey: 'test-moderation-key', fetchImpl: invalidImageUrlFetch },
  )
  assert.equal(largeResult.status, 'unavailable')
  assert.equal(calls, 1)

  const differentProviderError: typeof fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({
      error: { type: 'invalid_request_error', code: 'invalid_api_key', param: 'input' },
    }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  const invalidKeyResult = await moderateImageUrlWithFallback(
    'https://mudaala.store/api/moderation-image/signed-token',
    new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
    'jpg',
    { apiKey: 'test-moderation-key', fetchImpl: differentProviderError },
  )
  assert.equal(invalidKeyResult.status, 'unavailable')
  assert.equal(calls, 2)

  const providerDown: typeof fetch = async () => {
    calls += 1
    return new Response('temporarily unavailable', { status: 503 })
  }
  const unavailableResult = await moderateImageUrlWithFallback(
    'https://mudaala.store/api/moderation-image/signed-token',
    new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
    'jpg',
    { apiKey: 'test-moderation-key', fetchImpl: providerDown },
  )
  assert.equal(unavailableResult.status, 'unavailable')
  assert.equal(calls, 3)
})
