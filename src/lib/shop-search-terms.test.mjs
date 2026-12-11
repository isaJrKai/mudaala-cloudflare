import { describe, expect, it } from 'bun:test'
import { extractShopSearchTerms } from './shop-search-terms'

describe('shop search demand terms', () => {
  it('normalises case, punctuation and duplicate words', () => {
    expect(extractShopSearchTerms('  Samsung, SAMSUNG S24!  ')).toEqual(['samsung', 's24'])
  })

  it('keeps useful product/model words and local product names', () => {
    expect(extractShopSearchTerms('iPhone 15 Pro Max matooke')).toEqual(['iphone', 'pro', 'max', 'matooke'])
  })

  it('removes generic words and numeric-only tokens', () => {
    expect(extractShopSearchTerms('the best product for 256')).toEqual([])
  })

  it('never extracts part of a query containing contact details or a URL', () => {
    expect(extractShopSearchTerms('call +256 700 123 456 for rice')).toEqual([])
    expect(extractShopSearchTerms('seller@example.com rice')).toEqual([])
    expect(extractShopSearchTerms('https://example.com rice')).toEqual([])
  })

  it('bounds the number and length of saved terms', () => {
    expect(extractShopSearchTerms('alpha bravo charlie delta echo foxtrot golf')).toHaveLength(5)
    expect(extractShopSearchTerms('x'.repeat(121))).toEqual([])
  })

  it('handles unicode words', () => {
    expect(extractShopSearchTerms('matooké café')).toEqual(['matooké', 'café'])
  })
})
