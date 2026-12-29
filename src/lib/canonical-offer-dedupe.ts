export interface SellerProductOfferIdentity {
  id: string
  userId: string
  type: string
  canonicalProductId?: string | null
  description?: string
  contactPhone?: string
  contactWhatsapp?: string | null
  price?: number | null
  compareAtPrice?: number | null
  currency?: string
  priceNegotiable?: boolean
  unit?: string | null
  quantity?: number | null
  country?: string
  county?: string
  area?: string | null
  availabilityStatus?: string | null
  photos?: readonly string[]
  _count?: { variants?: number; businessProducts?: number }
}

function sameOfferKey(item: SellerProductOfferIdentity): string {
  return JSON.stringify([
    item.userId,
    item.canonicalProductId,
    (item.description ?? '').trim().replace(/\s+/g, ' '),
    item.contactPhone ?? null,
    item.contactWhatsapp ?? null,
    item.price ?? null,
    item.compareAtPrice ?? null,
    item.currency ?? null,
    item.priceNegotiable ?? false,
    item.unit ?? null,
    item.quantity ?? null,
    item.country ?? null,
    item.county ?? null,
    item.area ?? null,
    item.availabilityStatus ?? null,
  ])
}

function completeness(item: SellerProductOfferIdentity): number {
  return (item.photos?.length ?? 0) * 100
}

/**
 * Collapse only true duplicate offers: same seller, exact canonical product,
 * same commercial terms and location, and no separate variant or inventory
 * record. Different prices/terms, variants, inventory links and other shops
 * remain independently discoverable.
 *
 * When duplicate records differ only in media completeness, keep the one with
 * more photos. Ties preserve the caller's existing rank/order.
 */
export function dedupeSellerProductOffers<T extends SellerProductOfferIdentity>(items: readonly T[]): T[] {
  const winners = new Map<string, T>()

  for (const item of items) {
    if (item.type !== 'OFFER' || !item.canonicalProductId || !item._count ||
      (item._count.variants ?? 0) > 0 || (item._count.businessProducts ?? 0) > 0) {
      continue
    }

    const key = sameOfferKey(item)
    const existing = winners.get(key)
    if (!existing || completeness(item) > completeness(existing)) winners.set(key, item)
  }

  // Preserve the original order of each group's first appearance while
  // substituting its most complete duplicate when applicable.
  const emitted = new Set<string>()
  const result: T[] = []
  for (const item of items) {
    if (item.type !== 'OFFER' || !item.canonicalProductId || !item._count ||
      (item._count.variants ?? 0) > 0 || (item._count.businessProducts ?? 0) > 0) {
      result.push(item)
      continue
    }
    const key = sameOfferKey(item)
    if (emitted.has(key)) continue
    emitted.add(key)
    result.push(winners.get(key) ?? item)
  }
  // Rows that were deliberately left untouched are already included above.
  return result
}
