import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'bun:test'
import {
  hasActiveMediaEntitlement,
  advertisingEnabled,
  isAllowedShopVideoMime,
  mediaPublishingEnabled,
  mediaTestingModeEnabled,
  isMediaTestAdmin,
  canUseMediaFeatures,
  canUseAdvertisingFeatures,
  canPublishMedia,
  verifyStreamWebhookSignature,
  SHOP_VIDEO_MAX_DURATION_SECONDS,
} from './merchant-media'

describe('merchant media policy', () => {
  it('publishing is disabled unless explicitly enabled', () => {
    expect(mediaPublishingEnabled({})).toBe(false)
    expect(mediaPublishingEnabled({ MEDIA_PUBLISHING_ENABLED: 'false' })).toBe(false)
    expect(mediaPublishingEnabled({ MEDIA_PUBLISHING_ENABLED: 'true' })).toBe(true)
  })

  it('requires an explicit admin ID allowlist for private test mode', () => {
    const env = {
      MEDIA_TESTING_ENABLED: 'true',
      MEDIA_TEST_ADMIN_USER_IDS: 'admin-test-123',
      MEDIA_PUBLISHING_ENABLED: 'false',
      ADVERTISING_ENABLED: 'false',
    }
    expect(mediaTestingModeEnabled(env)).toBe(true)
    expect(isMediaTestAdmin('admin-test-123', true, env)).toBe(true)
    expect(isMediaTestAdmin('other-admin', true, env)).toBe(false)
    // The dedicated media allowlist grants access only to media test routes;
    // it does not grant general administrator privileges.
    expect(isMediaTestAdmin('admin-test-123', false, env)).toBe(true)
    expect(isMediaTestAdmin('admin-test-123', true, { ...env, MEDIA_TEST_ADMIN_USER_IDS: '' })).toBe(false)
    expect(isMediaTestAdmin('admin-test-123', true, { ...env, MEDIA_TESTING_ENABLED: 'false' })).toBe(false)
  })

  it('never permits public publishing while private test mode is active', () => {
    expect(canPublishMedia({ MEDIA_TESTING_ENABLED: 'true', MEDIA_PUBLISHING_ENABLED: 'true' })).toBe(false)
    expect(canPublishMedia({ MEDIA_TESTING_ENABLED: 'false', MEDIA_PUBLISHING_ENABLED: 'true' })).toBe(true)
    expect(canPublishMedia({ MEDIA_PUBLISHING_ENABLED: 'false' })).toBe(false)
  })

  it('makes private test mode override public rollout flags and fail closed', () => {
    const env = {
      MEDIA_TESTING_ENABLED: 'true',
      MEDIA_TEST_ADMIN_USER_IDS: 'admin-test-123',
      MEDIA_PUBLISHING_ENABLED: 'true',
      ADVERTISING_ENABLED: 'true',
    }
    expect(canUseMediaFeatures('admin-test-123', true, env)).toBe(true)
    expect(canUseAdvertisingFeatures('admin-test-123', true, env)).toBe(true)
    expect(canUseMediaFeatures('ordinary-user', false, env)).toBe(false)
    expect(canUseAdvertisingFeatures('ordinary-user', false, env)).toBe(false)
    expect(canUseMediaFeatures('other-admin', true, env)).toBe(false)
    expect(canUseAdvertisingFeatures('other-admin', true, env)).toBe(false)
    expect(canUseMediaFeatures('admin-test-123', true, { MEDIA_TESTING_ENABLED: 'true' })).toBe(false)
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
