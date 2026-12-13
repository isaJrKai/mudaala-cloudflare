import { describe, expect, test } from 'bun:test'
import { followUpEnquiryFingerprint, initialEnquiryFingerprint } from './enquiry-idempotency.ts'

describe('sender-global enquiry idempotency fingerprints', () => {
  test('normalizes semantically identical initial retries', () => {
    const first = initialEnquiryFingerprint({
      listingId: 'listing-a',
      sourceTagCode: 'shop-123',
      items: [{ listingId: 'listing-a', qty: 1 }],
      message: '  Is this available?  ',
    })
    const replay = initialEnquiryFingerprint({
      listingId: 'listing-a',
      sourceTagCode: 'SHOP-123',
      items: [{ listingId: 'listing-a', qty: 1 }],
      message: 'Is this available?',
    })
    expect(first).toBe(replay)
    expect(first).not.toBe(initialEnquiryFingerprint({
      listingId: 'listing-a',
      sourceTagCode: 'SHOP-123',
      message: 'Is this available?',
    }))
  })

  test('changes when any client-authored intent changes', () => {
    const base = { listingId: 'listing-a', message: 'Is this available?' }
    const fingerprint = initialEnquiryFingerprint(base)
    expect(initialEnquiryFingerprint({ ...base, listingId: 'listing-b' })).not.toBe(fingerprint)
    expect(initialEnquiryFingerprint({ ...base, message: 'Can I collect it?' })).not.toBe(fingerprint)
    expect(initialEnquiryFingerprint({ ...base, variantId: 'variant-a' })).not.toBe(fingerprint)
    expect(initialEnquiryFingerprint({ ...base, sourceTagCode: 'TAG-01' })).not.toBe(fingerprint)
    expect(initialEnquiryFingerprint({ ...base, items: [{ listingId: 'listing-a', qty: 2 }] })).not.toBe(fingerprint)
  })

  test('distinguishes initial submissions from follow-up messages', () => {
    const initial = initialEnquiryFingerprint({ listingId: 'listing-a', message: 'Same text' })
    const followUp = followUpEnquiryFingerprint({ enquiryId: 'thread-a', message: 'Same text' })
    expect(initial).not.toBe(followUp)
  })
})
