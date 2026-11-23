import { describe, expect, it } from 'bun:test'
import { ENQUIRY_DELIVERY_MAX_ATTEMPTS, ENQUIRY_DELIVERY_CONCURRENCY, enquiryDeliveryRetryAt, mapWithConcurrency } from './enquiry-delivery-policy'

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

  
  it('preserves result order while keeping retry workers within the concurrency bound', async () => {
    const items = Array.from({ length: 12 }, (_, index) => index)
    let active = 0
    let peak = 0
    const results = await mapWithConcurrency(items, ENQUIRY_DELIVERY_CONCURRENCY, async (item) => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      active -= 1
      return item * 2
    })
    expect(peak).toBeLessThanOrEqual(ENQUIRY_DELIVERY_CONCURRENCY)
    expect(results).toEqual(items.map((item) => item * 2))
  })
})
