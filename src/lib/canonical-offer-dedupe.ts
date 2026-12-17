export interface SellerProductOfferIdentity {
  id: string
  userId: string
  type: string
  canonicalProductId?: string | null
}

/**
 * Keep one browse card for each exact product per seller.
 *
 * Canonical identity is shared across the marketplace, but the offer remains
 * merchant-specific. Therefore two shops selling the same product both stay
 * visible. Only repeated OFFER rows from the same shop collapse; requests and
 * legacy rows without a canonical identity remain untouched.
 *
 * Input order is preserved, so callers keep the highest-ranked/freshest offer.
 */
export function dedupeSellerProductOffers<T extends SellerProductOfferIdentity>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  const result: T[] = []

  for (const item of items) {
    if (item.type !== 'OFFER' || !item.canonicalProductId) {
      result.push(item)
      continue
    }
    const key = `${item.userId.length}:${item.userId}:${item.canonicalProductId}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}
