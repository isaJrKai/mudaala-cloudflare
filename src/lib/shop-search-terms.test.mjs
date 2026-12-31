import { describe, expect, it } from 'bun:test'
import {
  normalizeShopSearchQuery,
  shopProductMatchesQuery,
  shopProductMatchScore,
  shopProductSearchableText,
} from './shop-search-terms'

describe('shop search query privacy and normalization', () => {
  it('keeps the normalized phrase while removing punctuation and duplicate words', () => {
    expect(normalizeShopSearchQuery('  Samsung, SAMSUNG S24!  ')).toBe('samsung s24')
  })

  it('preserves useful local product names and removes accents for matching', () => {
    expect(normalizeShopSearchQuery('iPhone 15 Pro Max matooke')).toBe('iphone pro max matooke')
    expect(normalizeShopSearchQuery('matooké café')).toBe('matooke cafe')
  })

  it('omits generic-only, numeric-only and very short searches', () => {
    expect(normalizeShopSearchQuery('the best product for 256')).toBeNull()
    expect(normalizeShopSearchQuery('123456')).toBeNull()
    expect(normalizeShopSearchQuery('x')).toBeNull()
  })

  it('never stores a query containing contact details or a URL', () => {
    expect(normalizeShopSearchQuery('call +256 700 123 456 for rice')).toBeNull()
    expect(normalizeShopSearchQuery('seller@example.com rice')).toBeNull()
    expect(normalizeShopSearchQuery('https://example.com rice')).toBeNull()
  })

  it('bounds phrase length', () => {
    expect(normalizeShopSearchQuery('samsung '.repeat(20))).toBeNull()
  })
})

describe('shop product search matching', () => {
  const product = {
    title: 'Galaxy Phone',
    place: 'Kampala, Central',
    group: 'Phones and tablets',
    brand: 'Samsung',
    model: 'Galaxy S24 Ultra',
    attributes: { storage: '256GB', colour: 'Black' },
  }

  it('matches words across title, location, category, brand, model and attributes', () => {
    for (const query of ['galaxy', 'KAMPALA', 'phones and tablets', 'samsung', 's24 ultra', 'storage 256gb', 'colour black']) {
      expect(shopProductMatchesQuery(product, query)).toBe(true)
    }
  })

  it('matches the same product when query words are in a different order', () => {
    expect(shopProductMatchesQuery(product, 'black galaxy s24 samsung')).toBe(true)
  })

  it('requires every meaningful word to match the same product', () => {
    expect(shopProductMatchesQuery(product, 'galaxy mattress')).toBe(false)
  })

  it('scores partial alternatives without claiming they are exact matches', () => {
    expect(shopProductMatchScore(product, 'black mattress')).toBe(1)
    expect(shopProductMatchScore(product, 'mattress wardrobe')).toBe(0)
  })

  it('uses normalized text for search', () => {
    expect(shopProductSearchableText(product)).toContain('samsung')
  })
})
