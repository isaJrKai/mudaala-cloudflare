import { describe, expect, it } from 'bun:test'
import { dedupeSellerProductOffers } from './canonical-offer-dedupe'

const emptyRelations = { variants: 0, businessProducts: 0 }
const common = {
  userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1',
  price: 30000, compareAtPrice: 45000, currency: 'UGX', priceNegotiable: true,
  unit: 'litre', quantity: null, country: 'UG', county: 'Kampala', area: 'Nansana',
  availabilityStatus: 'UNKNOWN', _count: emptyRelations,
}

describe('canonical seller-offer deduplication', () => {
  it('keeps one exact duplicate and prefers the row with more photos', () => {
    const items = [
      { ...common, id: 'recent-one-photo', photos: ['/a.jpg'] },
      { ...common, id: 'older-four-photos', photos: ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg'] },
      { ...common, id: 'different-product', canonicalProductId: 'cp-2', photos: [] },
    ]
    expect(dedupeSellerProductOffers(items).map((item) => item.id)).toEqual(['older-four-photos', 'different-product'])
  })

  it('preserves separate merchant offers for the same canonical product', () => {
    const items = [
      { ...common, id: 'shop-a-offer' },
      { ...common, id: 'shop-b-offer', userId: 'shop-b' },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('preserves offers with different commercial terms or service areas', () => {
    const items = [
      { ...common, id: 'price-a' },
      { ...common, id: 'price-b', price: 32000 },
      { ...common, id: 'area-b', area: 'Kawempe' },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('preserves listings with variants or linked inventory records', () => {
    const items = [
      { ...common, id: 'variants-a', _count: { variants: 2, businessProducts: 0 } },
      { ...common, id: 'variants-b', _count: { variants: 1, businessProducts: 0 } },
      { ...common, id: 'inventory-a', _count: { variants: 0, businessProducts: 1 } },
      { ...common, id: 'inventory-b', _count: { variants: 0, businessProducts: 1 } },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('never collapses requests or legacy rows without the required evidence', () => {
    const items = [
      { id: 'request-a', userId: 'shop-a', type: 'REQUEST', canonicalProductId: null },
      { id: 'request-b', userId: 'shop-a', type: 'REQUEST', canonicalProductId: null },
      { id: 'legacy-a', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1' },
      { id: 'legacy-b', userId: 'shop-a', type: 'OFFER', canonicalProductId: 'cp-1' },
    ]
    expect(dedupeSellerProductOffers(items)).toEqual(items)
  })

  it('does not mutate the input array', () => {
    const items = [
      { ...common, id: 'a' },
      { ...common, id: 'b' },
    ]
    const original = [...items]
    dedupeSellerProductOffers(items)
    expect(items).toEqual(original)
  })
})
