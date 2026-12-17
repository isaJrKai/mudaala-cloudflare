import { describe, expect, it } from 'bun:test'
import { buyerIdentityStatus, createSaleBuyerIdentityKey } from './sale-confirmation-evidence.ts'

describe('sale confirmation buyer identity evidence', () => {
  it('links an enquiry buyer without storing their raw identity', () => {
    const key = createSaleBuyerIdentityKey({ secret: 'test-secret', shopperId: 'buyer-1' })
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    expect(key).not.toContain('buyer-1')
    expect(buyerIdentityStatus(key)).toBe('IDENTITY_LINKED')
  })
  it('uses the authenticated responder only when no enquiry identity exists', () => {
    const key = createSaleBuyerIdentityKey({ secret: 'test-secret', responderUserId: 'buyer-2' })
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    expect(key).toBe(createSaleBuyerIdentityKey({ secret: 'test-secret', responderUserId: 'buyer-2' }))
    expect(key).not.toBe(createSaleBuyerIdentityKey({ secret: 'test-secret', responderUserId: 'buyer-3' }))
  })
  it('keeps an unsigned QR response explicitly unlinked', () => {
    expect(createSaleBuyerIdentityKey({ secret: 'test-secret' })).toBeNull()
    expect(buyerIdentityStatus(null)).toBe('UNLINKED')
    expect(createSaleBuyerIdentityKey({ secret: null, responderUserId: 'buyer-2' })).toBeNull()
  })
  it('prefers the enquiry identity over a different session identity', () => {
    const byEnquiry = createSaleBuyerIdentityKey({
      secret: 'test-secret', shopperId: 'buyer-enquiry', responderUserId: 'buyer-session',
    })
    const explicit = createSaleBuyerIdentityKey({ secret: 'test-secret', shopperId: 'buyer-enquiry' })
    expect(byEnquiry).toBe(explicit)
  })
})
