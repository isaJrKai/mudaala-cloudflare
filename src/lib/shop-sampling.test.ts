// @ts-nocheck
import { describe, expect, test } from 'bun:test'
import { groupShopsByCategory, sampleShops } from './shop-sampling'

const shops = Array.from({ length: 18 }, (_, index) => ({
  id: `shop-${index}`,
  category: index % 2 === 0 ? 'food-groceries' : 'electronics',
}))

describe('shop sampling', () => {
  test('returns only the requested number without mutating the source', () => {
    const original = [...shops]
    const sample = sampleShops(shops, 4, '2026-12-30')
    expect(sample).toHaveLength(4)
    expect(new Set(sample.map((shop) => shop.id)).size).toBe(4)
    expect(shops).toEqual(original)
  })

  test('is stable for a rotation seed and changes across seeds', () => {
    expect(sampleShops(shops, 4, 'day-one').map((shop) => shop.id))
      .toEqual(sampleShops(shops, 4, 'day-one').map((shop) => shop.id))
    expect(sampleShops(shops, 4, 'day-one').map((shop) => shop.id))
      .not.toEqual(sampleShops(shops, 4, 'day-two').map((shop) => shop.id))
  })

  test('groups shops by their actual category', () => {
    const groups = groupShopsByCategory(shops)
    expect(groups.map((group) => group.key).sort()).toEqual(['electronics', 'food-groceries'])
    expect(groups.every((group) => group.shops.length === 9)).toBe(true)
  })
})
