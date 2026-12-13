// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import {
  diversifySearchResultsBySeller,
  getSearchableAttributeValues,
  getSearchTermGroups,
  normalizeSearchText,
  parseSearchIntent,
  scoreListingSearch,
  searchTextMatchesGroup,
} from './search'

describe('customer-friendly search', () => {
  it('normalizes Unicode styling, accents, punctuation and case', () => {
    expect(normalizeSearchText('𝐏𝐞𝐫𝐟𝐮𝐦𝐞 - Café')).toBe('perfume cafe')
  })

  it('understands common Ugandan product vocabulary', () => {
    const groups = getSearchTermGroups('matooke')
    expect(groups).toHaveLength(1)
    expect(groups[0]?.terms).toContain('matoke')
    expect(groups[0]?.categories).toContain('farm-produce')
  })

  it('understands common Ugandan market names and food vocabulary', () => {
    const dodo = getSearchTermGroups('dodo')
    const greens = getSearchTermGroups('sukuma wiki')
    const posho = getSearchTermGroups('posho')
    expect(dodo[0]?.terms).toContain('amaranth')
    expect(dodo[0]?.categories).toContain('farm-produce')
    expect(greens).toHaveLength(2)
    expect(greens.every((group) => group.terms.includes('collard greens'))).toBe(true)
    expect(posho[0]?.categories).toContain('food-groceries')
  })

  it('understands common Luganda product terms and a common charcoal typo', () => {
    const examples = [
      { query: 'amatooke', synonym: 'matooke', category: 'farm-produce' },
      { query: 'engatto', synonym: 'shoe', category: 'textiles-clothing' },
      { query: 'essimu', synonym: 'phone', category: 'electronics' },
      { query: 'charcol', synonym: 'charcoal', category: 'other' },
    ]
    for (const example of examples) {
      const groups = getSearchTermGroups(example.query)
      expect(groups.some((group) => group.terms.includes(example.synonym))).toBe(true)
      expect(groups.some((group) => group.categories.includes(example.category))).toBe(true)
    }
  })

  it('extracts UGX-style shorthand price intent without searching the number as a word', () => {
    expect(parseSearchIntent('perfume under 50k')).toEqual({ text: 'perfume', maxPrice: 50000 })
    expect(parseSearchIntent('rice between UGX 2,000 and 5,000')).toEqual({
      text: 'rice', minPrice: 2000, maxPrice: 5000,
    })
  })

  it('keeps multi-product searches specific instead of widening to a broad shared category', () => {
    const groups = getSearchTermGroups('phone charger')
    expect(groups).toHaveLength(2)
    expect(groups.every((group) => group.categories.length === 0)).toBe(true)
  })

  it('matches dedicated brand and model fields even when the title is generic', () => {
    const structured = scoreListingSearch({ title: 'Smartphone', brand: 'Samsung', model: 'Galaxy S24 Ultra' }, 'Samsung Galaxy S24 Ultra')
    const titleOnly = scoreListingSearch({ title: 'Smartphone' }, 'Samsung Galaxy S24 Ultra')
    expect(structured).toBeGreaterThan(titleOnly)
  })

  it('matches buyer terms against dedicated brand and model values', () => {
    const group = getSearchTermGroups('Samsung')[0]!
    expect(searchTextMatchesGroup(group, ['Smartphone', 'Samsung Galaxy S24 Ultra'])).toBe(true)
  })

  it('includes bounded scalar taxonomy attributes in product search text', () => {
    const attributes = { colour: 'Black', storage: '256GB', shoeSize: '42', nested: { ignored: true }, tags: ['ignored'] }
    expect(getSearchableAttributeValues(attributes)).toEqual([
      'colour Black', 'storage 256GB', 'shoe Size 42',
    ])
    const withAttributes = scoreListingSearch({ title: 'Smartphone', attributes }, '256GB')
    const withoutAttributes = scoreListingSearch({ title: 'Smartphone' }, '256GB')
    const optionGroup = getSearchTermGroups('256GB')[0]!
    expect(searchTextMatchesGroup(optionGroup, getSearchableAttributeValues(attributes))).toBe(true)
    expect(withAttributes).toBeGreaterThan(withoutAttributes)

    const manyAttributes = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`field${index}`, 'value']))
    expect(getSearchableAttributeValues(manyAttributes)).toHaveLength(32)
  })

  it('ranks an exact product title above a weak descriptive match', () => {
    const exact = scoreListingSearch({ title: 'Samsung Galaxy S24 Ultra' }, 'Samsung Galaxy S24 Ultra')
    const weak = scoreListingSearch({ title: 'Android smartphone in good condition' }, 'Samsung Galaxy S24 Ultra')
    expect(exact).toBeGreaterThan(weak)
  })
})

describe('shop-diverse search ordering', () => {
  it('shows the best result from each shop before a second result from any shop', () => {
    const ranked = [
      { id: 'a1', shop: 'shop-a', score: 100 },
      { id: 'a2', shop: 'shop-a', score: 95 },
      { id: 'b1', shop: 'shop-b', score: 80 },
      { id: 'c1', shop: 'shop-c', score: 75 },
      { id: 'b2', shop: 'shop-b', score: 60 },
    ]
    const result = diversifySearchResultsBySeller(ranked, (item) => item.shop)
    expect(result.map((item) => item.id)).toEqual(['a1', 'b1', 'c1', 'a2', 'b2'])
  })

  it('preserves every result and preserves each shop\'s internal relevance order', () => {
    const ranked = [
      { id: 'a1', shop: 'a' },
      { id: 'b1', shop: 'b' },
      { id: 'a2', shop: 'a' },
      { id: 'a3', shop: 'a' },
      { id: 'b2', shop: 'b' },
    ]
    const result = diversifySearchResultsBySeller(ranked, (item) => item.shop)
    expect(result).toHaveLength(ranked.length)
    expect(result.map((item) => item.id)).toEqual(['a1', 'b1', 'a2', 'a3', 'b2'])
  })


  it('does not promote a shop beyond the three-result lookahead window', () => {
    const ranked = [
      { id: 'a1', shop: 'a' },
      { id: 'a2', shop: 'a' },
      { id: 'a3', shop: 'a' },
      { id: 'a4', shop: 'a' },
      { id: 'a5', shop: 'a' },
      { id: 'b1', shop: 'b' },
    ]
    const result = diversifySearchResultsBySeller(ranked, (item) => item.shop)
    expect(result.slice(0, 2).map((item) => item.id)).toEqual(['a1', 'a2'])
    expect(result).toHaveLength(ranked.length)
  })

  it('does not reorder a single-shop result set', () => {
    const ranked = [{ id: 'a1', shop: 'a' }, { id: 'a2', shop: 'a' }]
    expect(diversifySearchResultsBySeller(ranked, (item) => item.shop)).toEqual(ranked)
  })
})
