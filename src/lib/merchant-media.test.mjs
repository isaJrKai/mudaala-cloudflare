import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'bun:test'
import {
  hasActiveMediaEntitlement,
  advertisingEnabled,
  isAllowedShopVideoMime,
  mediaPublishingEnabled,
  verifyStreamWebhookSignature,
  SHOP_VIDEO_MAX_DURATION_SECONDS,
} from './merchant-media'

describe('merchant media policy', () => {
  it('publishing is disabled unless explicitly enabled', () => {
    expect(mediaPublishingEnabled({})).toBe(false)
    expect(mediaPublishingEnabled({ MEDIA_PUBLISHING_ENABLED: 'false' })).toBe(false)
    expect(mediaPublishingEnabled({ MEDIA_PUBLISHING_ENABLED: 'true' })).toBe(true)
  })

  it('requires verified shop and active in-date entitlement', () => {
    const now = new Date('2026-11-28T10:00:00Z')
    const active = { status: 'ACTIVE', startsAt: new Date('2026-11-01T00:00:00Z'), endsAt: new Date('2026-12-01T00:00:00Z') }
    expect(hasActiveMediaEntitlement({ verified: true, entitlement: active, now })).toBe(true)
    expect(hasActiveMediaEntitlement({ verified: false, entitlement: active, now })).toBe(false)
    expect(hasActiveMediaEntitlement({ verified: true, entitlement: { ...active, status: 'SUSPENDED' }, now })).toBe(false)
    expect(hasActiveMediaEntitlement({ verified: true, entitlement: { ...active, endsAt: new Date('2026-11-28T09:59:59Z') }, now })).toBe(false)
    expect(hasActiveMediaEntitlement({ verified: true, entitlement: null, now })).toBe(false)
  })

  it('accepts only the intended video mime allowlist', () => {
    expect(isAllowedShopVideoMime('video/mp4')).toBe(true)
    expect(isAllowedShopVideoMime('video/webm')).toBe(true)
    expect(isAllowedShopVideoMime('video/quicktime')).toBe(true)
    expect(isAllowedShopVideoMime('application/octet-stream')).toBe(false)
    expect(isAllowedShopVideoMime('image/jpeg')).toBe(false)
  })

  it('verifies exact-body Cloudflare HMAC signature and rejects replay/stale signatures', () => {
    const raw = '{"uid":"0123456789abcdef0123456789abcdef","readyToStream":true}'
    const timestamp = '1795860000'
    const secret = 'unit-test-webhook-secret'
    const signature = createHmac('sha256', secret).update(timestamp + '.' + raw).digest('hex')
    const header = 'time=' + timestamp + ',sig1=' + signature
    const now = Number(timestamp)
    expect(verifyStreamWebhookSignature(raw, header, secret, now)).toBe(true)
    expect(verifyStreamWebhookSignature(raw + ' ', header, secret, now)).toBe(false)
    expect(verifyStreamWebhookSignature(raw, header, secret, now + 301)).toBe(false)
    expect(verifyStreamWebhookSignature(raw, header, 'wrong-secret', now)).toBe(false)
  })

  it('keeps paid ad serving disabled unless explicitly enabled', () => {
    expect(advertisingEnabled({})).toBe(false)
    expect(advertisingEnabled({ ADVERTISING_ENABLED: 'false' })).toBe(false)
    expect(advertisingEnabled({ ADVERTISING_ENABLED: 'true' })).toBe(true)
  })

  it('caps shop stories at 30 seconds', () => {
    expect(SHOP_VIDEO_MAX_DURATION_SECONDS).toBe(30)
  })
})
