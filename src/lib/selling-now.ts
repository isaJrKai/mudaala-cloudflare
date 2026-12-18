export const SELLING_NOW_HEARTBEAT_INTERVAL_MS = 30_000
export const SELLING_NOW_PRESENCE_TTL_MS = 95_000
export const SELLING_NOW_MAX_OFFER_LIFETIME_MS = 12 * 60 * 60 * 1000
export const SELLING_NOW_REPOST_COOLDOWN_MS = 5 * 60 * 1000
export const SELLING_NOW_MAX_ACTIVE_OFFERS_PER_SELLER = 5
export const SELLING_NOW_FEED_LIMIT = 12
export const SELLING_NOW_CANDIDATE_LIMIT = 80

export interface SellingNowPresenceState {
  status: string
  activeUntil: Date | string
  expiresAt: Date | string
}

export function isSellingNowVisible(offer: SellingNowPresenceState, now = new Date()): boolean {
  return offer.status === 'LIVE' &&
    new Date(offer.activeUntil).getTime() > now.getTime() &&
    new Date(offer.expiresAt).getTime() > now.getTime()
}

export function diversifySellingNowOffers<T extends { sellerId: string }>(
  candidates: readonly T[],
  limit = SELLING_NOW_FEED_LIMIT,
): T[] {
  if (limit <= 0) return []
  const selected: T[] = []
  const counts = new Map<string, number>()

  // First pass gives each shop one opportunity before any shop gets a second.
  for (const offer of candidates) {
    if (selected.length >= limit) break
    if (counts.has(offer.sellerId)) continue
    selected.push(offer)
    counts.set(offer.sellerId, 1)
  }

  // Sparse markets can still show more inventory, but cap each shop at two
  // offers in this compact surface so one seller cannot fill the whole strip.
  for (const offer of candidates) {
    if (selected.length >= limit) break
    if (selected.includes(offer)) continue
    const count = counts.get(offer.sellerId) ?? 0
    if (count >= 2) continue
    selected.push(offer)
    counts.set(offer.sellerId, count + 1)
  }

  return selected
}
