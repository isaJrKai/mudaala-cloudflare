// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { effectiveCategoryInterestScore, preferredCategoryFromInterests } from './category-interest'

describe('category interest explanations', () => {
  it('requires repeated intent at or above the effective score threshold', () => {
    expect(preferredCategoryFromInterests([
      { category: 'electronics', score: 3, lastSelectedAt: '2026-12-13T00:00:00.000Z' },
      { category: 'farm-produce', score: 9, lastSelectedAt: '2026-12-13T00:00:00.000Z' },
    ], new Date('2026-12-13T00:00:00.000Z'))).toBe('farm-produce')
  })

  it('decays category interest with a 30-day half-life', () => {
    const interest = { category: 'electronics', score: 12, lastSelectedAt: '2026-11-13T00:00:00.000Z' }
    expect(effectiveCategoryInterestScore(interest, new Date('2026-12-13T00:00:00.000Z'))).toBeCloseTo(6)
    expect(preferredCategoryFromInterests([interest], new Date('2026-12-13T00:00:00.000Z'))).toBe('electronics')
    expect(preferredCategoryFromInterests([interest], new Date('2027-01-12T00:00:00.000Z'))).toBeNull()
  })

  it('does not produce an explanation for an invalid timestamp', () => {
    expect(preferredCategoryFromInterests([
      { category: 'electronics', score: 100, lastSelectedAt: 'invalid' },
    ])).toBeNull()
  })
})
