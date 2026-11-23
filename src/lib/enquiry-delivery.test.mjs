import { describe, expect, it } from 'bun:test'
import { ENQUIRY_DELIVERY_MAX_ATTEMPTS, enquiryDeliveryRetryAt } from './enquiry-delivery-policy'

describe('Telegram enquiry delivery retry policy', () => {
  const now = new Date('2026-11-23T00:00:00.000Z')

  it('backs off by 15, 30 and 60 minutes, capped at one hour', () => {
    expect(enquiryDeliveryRetryAt(now, 1)?.toISOString()).toBe('2026-11-23T00:15:00.000Z')
    expect(enquiryDeliveryRetryAt(now, 2)?.toISOString()).toBe('2026-11-23T00:30:00.000Z')
    expect(enquiryDeliveryRetryAt(now, 3)?.toISOString()).toBe('2026-11-23T01:00:00.000Z')
    expect(enquiryDeliveryRetryAt(now, 4)?.toISOString()).toBe('2026-11-23T01:00:00.000Z')
  })

  it('stops retrying at the bounded attempt limit', () => {
    expect(enquiryDeliveryRetryAt(now, ENQUIRY_DELIVERY_MAX_ATTEMPTS)).toBeNull()
    expect(enquiryDeliveryRetryAt(now, 0)).toBeNull()
  })
})
