import { describe, expect, it } from 'bun:test'
import { dedupeSellerProductOffers } from './canonical-offer-dedupe'

describe('canonical seller-offer deduplication', () => {
  it('keeps the first offer for a canonical product within one shop', () => {
    const items = [
      { id: 'offer-new', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1', price: 100 },
      { id: 'offer-old', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1', price: 120 },
      { id: 'offer-other', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-2', price: 80 },
    ]
    expect(dedupeSellerProductOffers(items).map((item) => item.id)).toEqual(['offer-new', 'offer-other'])
  })

  it('preserves separate merchant offers for the same canonical product', () => {
    const items = [
      { id: 'shop-a-offer', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-shared' },
      { id: 'shop-b-offer', userId: 'shop-b', type: 'OFFER', canonicalProductId: 'cp-shared' },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('never collapses requests or legacy rows without a canonical identity', () => {
    const items = [
      { id: 'request-a', userId: 'shop-a', type: 'REQUEST', canonicalProductId: null },
      { id: 'request-b', userId: 'shop-a', type: 'REQUEST', canonicalProductId: null },
      { id: 'legacy-a', userId: 'shop-a', type: 'OFFER' },
      { id: 'legacy-b', userId: 'shop-a', type: 'OFFER' },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('does not mutate the input array', () => {
    const items = [
      { id: 'a', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1' },
      { id: 'b', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1' },
    ]
    const original = [...items]
    dedupeSellerProductOffers(items)
    expect(items).toEqual(original)
  })
})
