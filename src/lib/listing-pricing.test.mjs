// Bun runs this focused pricing test in CI.
import { describe, expect, it } from 'bun:test'
import { getListingPriceSummary } from './listing-pricing.ts'

describe('getListingPriceSummary', () => {
  it('returns the exact saving and a conservative whole percentage', () => {
    expect(getListingPriceSummary(7_000, 10_000)).toEqual({
      isDiscounted: true,
      savingsAmount: 3_000,
      discountPercent: 30,
    })
    expect(getListingPriceSummary(100, 130).discountPercent).toBe(23)
    // This integer ratio is exactly 29%, even though 29 / 100 is not exact in binary floating point.
    expect(getListingPriceSummary(71, 100).discountPercent).toBe(29)
  })

  it('does not show a zero-percent label for a real but tiny markdown', () => {
    expect(getListingPriceSummary(999, 1_000)).toEqual({
      isDiscounted: true,
      savingsAmount: 1,
      discountPercent: null,
    })
  })

  it('does not round a positive selling price up to a 100-percent saving', () => {
    expect(getListingPriceSummary(1, 1_000_000).discountPercent).toBe(99)
  })

  it('allows a genuinely free item to represent a 100-percent reduction', () => {
    expect(getListingPriceSummary(0, 1_000).discountPercent).toBe(100)
  })

  it('rejects missing, non-finite, negative, equal, or lower reference prices', () => {
    for (const [current, reference] of [
      [null, 100],
      [100, null],
      [Number.NaN, 100],
      [100, Number.POSITIVE_INFINITY],
      [-1, 100],
      [100, 100],
      [101, 100],
      [0, 0],
    ]) {
      expect(getListingPriceSummary(current, reference).isDiscounted).toBe(false)
    }
  })
})
