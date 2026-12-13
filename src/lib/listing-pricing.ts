/**
 * One conservative, shared markdown calculation for every customer-facing
 * surface. Reference prices are seller-entered; this function validates the
 * arithmetic, not the seller's historical price claim.
 */
import { toScaledInteger } from './exact-decimal'

export interface ListingPriceSummary {
  isDiscounted: boolean
  savingsAmount: number | null
  discountPercent: number | null
}

export function getListingPriceSummary(
  currentPrice: number | null,
  referencePrice: number | null,
): ListingPriceSummary {
  if (
    currentPrice === null
    || referencePrice === null
    || !Number.isSafeInteger(currentPrice)
    || !Number.isSafeInteger(referencePrice)
    || currentPrice < 0
    || referencePrice <= 0
    || referencePrice <= currentPrice
  ) {
    return { isDiscounted: false, savingsAmount: null, discountPercent: null }
  }

  const current = toScaledInteger(currentPrice, 0)
  const reference = toScaledInteger(referencePrice, 0)
  if (current === null || reference === null || reference <= current) {
    return { isDiscounted: false, savingsAmount: null, discountPercent: null }
  }

  const savings = reference - current
  // Public UGX prices are whole shillings. BigInt division makes floor
  // mathematically exact (e.g. 29 / 100 is exactly 29%, not a float artifact).
  const wholePercent = Number((savings * BigInt(100)) / reference)

  return {
    isDiscounted: true,
    savingsAmount: Number(savings),
    discountPercent: wholePercent > 0 ? wholePercent : null,
  }
}
