/**
 * One conservative, shared markdown calculation for every customer-facing
 * surface. Reference prices are seller-entered; this function validates the
 * arithmetic, not the seller's historical price claim.
 */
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
    || !Number.isFinite(currentPrice)
    || !Number.isFinite(referencePrice)
    || currentPrice < 0
    || referencePrice <= 0
    || referencePrice <= currentPrice
  ) {
    return { isDiscounted: false, savingsAmount: null, discountPercent: null }
  }

  const savingsAmount = referencePrice - currentPrice
  // Floor rather than round so a displayed percentage never overstates the
  // saving. Tiny markdowns remain visible as a crossed-out reference price,
  // but do not get a misleading "0% off" label.
  const wholePercent = Math.floor((savingsAmount / referencePrice) * 100)

  return {
    isDiscounted: true,
    savingsAmount,
    discountPercent: wholePercent > 0 ? wholePercent : null,
  }
}
