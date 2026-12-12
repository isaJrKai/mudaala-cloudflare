import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizeModerationProviderMessage } from './image-moderation'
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
