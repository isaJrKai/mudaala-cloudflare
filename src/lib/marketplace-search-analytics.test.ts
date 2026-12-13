// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { visibleMarketplaceSearchTerms } from './marketplace-search-analytics'

describe('marketplace search trend visibility', () => {
  it('hides terms until five searches have accumulated', () => {
    const visible = visibleMarketplaceSearchTerms([
      { term: 'charcoal', searches: 4, zeroResultSearches: 4 },
      { term: 'phones', searches: 5, zeroResultSearches: 2 },
    ])
    expect(visible.map((row) => row.term)).toEqual(['phones'])
  })

  it('orders by search count and never exposes invalid counters', () => {
    const visible = visibleMarketplaceSearchTerms([
      { term: 'rice', searches: 9, zeroResultSearches: 10 },
      { term: 'charcoal', searches: 8, zeroResultSearches: 2 },
      { term: 'cement', searches: 12, zeroResultSearches: 0 },
    ])
    expect(visible.map((row) => row.term)).toEqual(['cement', 'charcoal'])
  })

  it('caps visible demand terms at eight', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      term: `term-${index}`,
      searches: 20 - index,
      zeroResultSearches: 0,
    }))
    expect(visibleMarketplaceSearchTerms(rows)).toHaveLength(8)
  })
})
