import { describe, expect, it } from 'bun:test'
import { saleRequestFingerprint } from './business-records'

describe('sale request fingerprints', () => {
  it('normalizes item ordering and default channel semantics', () => {
    const first = saleRequestFingerprint({
      items: [
        { productId: 'product_b', quantity: 2 },
        { productId: 'product_a', quantity: 1.5 },
      ],
    } as never)
    const replay = saleRequestFingerprint({
      channel: 'OTHER',
      notes: null,
      enquiryId: null,
      items: [
        { productId: 'product_a', quantity: 1.5 },
        { productId: 'product_b', quantity: 2 },
      ],
    } as never)
    expect(first).toBe(replay)
  })

  it('changes when a quantity or explicit price changes', () => {
    const base = {
      channel: 'OTHER' as const,
      items: [{ productId: 'product_a', quantity: 1 }],
    }
    expect(saleRequestFingerprint(base)).not.toBe(saleRequestFingerprint({
      ...base, items: [{ productId: 'product_a', quantity: 2 }],
    }))
    expect(saleRequestFingerprint(base)).not.toBe(saleRequestFingerprint({
      ...base, items: [{ productId: 'product_a', quantity: 1, unitPrice: 1000 }],
    }))
  })
})
