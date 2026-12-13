// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { filterThresholdedMarketplaceDemand, MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW } from './marketplace-demand'

describe('thresholded marketplace demand', () => {
  it('suppresses low-volume search terms before seller exposure', () => {
    const rows = [
      { term: 'rare item', searches: 1 },
      { term: 'shoes', searches: MINIMUM_MARKETPLACE_SEARCHES_TO_SHOW - 1 },
      { term: 'charcoal', searches: 14 },
      { term: 'phones', searches: 5 },
    ]

    expect(filterThresholdedMarketplaceDemand(rows)).toEqual([
      { term: 'charcoal', searches: 14 },
      { term: 'phones', searches: 5 },
    ])
  })

  it('rejects invalid counters and preserves search-event counts without relabelling them as people', () => {
    const rows = [
      { term: 'rice', searches: 12 },
      { term: 'invalid', searches: Number.NaN },
      { term: 'negative', searches: -3 },
      { term: 'fraction', searches: 5.5 },
    ]

    expect(filterThresholdedMarketplaceDemand(rows)).toEqual([
      { term: 'rice', searches: 12 },
    ])
  })
})
