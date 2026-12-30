/**
 * Buyer-aware, explainable recommendation ranking.
 *
 * Only explicit, account-owned actions are used as personal signals:
 * category choices, saved products/searches, followed shops, enquiries and
 * purchases confirmed by the buyer. No raw search stream, contact detail,
 * device identifier or inferred sensitive attribute is accepted here.
 */
export type RecommendationSeed = {
  category: string
  title?: string | null
  description?: string | null
  brand?: string | null
  model?: string | null
}

export type BuyerRecommendationProfile = {
  categoryInterests?: Array<{ category: string; score: number; lastSelectedAt: Date | string }>
  savedProducts?: RecommendationSeed[]
  savedSearches?: Array<{ category?: string | null; query?: string | null }>
  followedShopIds?: string[]
  recentEnquiries?: RecommendationSeed[]
  confirmedPurchases?: RecommendationSeed[]
  preferredCategory?: string | null
}

export type BuyerRecommendationCandidate = {
  id: string
  userId: string
  title: string
  description?: string | null
  category: string
  brand?: string | null
  model?: string | null
  area?: string | null
  county?: string | null
  publishedAt: Date
  refreshedAt: Date
  distanceMeters?: number | null
  sellerImpressions7d?: number
  sellerAgeDays?: number
  buyerConfirmedSales90d?: number
}

export type BuyerRecommendationContext = {
  now?: Date
  limit?: number
  rotationBucket?: number
  personalization?: boolean
}

export type RankedBuyerRecommendation = {
  candidate: BuyerRecommendationCandidate
  score: number
  reasons: string[]
  scoreBreakdown: {
    buyerIntent: number
    relationships: number
    proximity: number
    freshness: number
    exposureFairness: number
    confirmedOutcomes: number
  }
}

function tokens(value: string): Set<string> {
  return new Set(
    value.normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'new', 'good', 'best', 'price', 'product', 'products', 'item', 'items', 'available', 'sale', 'buy', 'sell'].includes(word)),
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function ageDays(date: Date, now: Date): number {
  const timestamp = date.getTime()
  if (!Number.isFinite(timestamp)) return 365
  return Math.max(0, (now.getTime() - timestamp) / 86_400_000)
}

function textOf(seed: RecommendationSeed): string {
  return [seed.title, seed.description, seed.brand, seed.model].filter(Boolean).join(' ')
}

function similarity(candidate: BuyerRecommendationCandidate, seed: RecommendationSeed): number {
  const left = tokens([candidate.title, candidate.description, candidate.brand, candidate.model].filter(Boolean).join(' '))
  const right = tokens(textOf(seed))
  if (left.size === 0 || right.size === 0) return 0
  const shared = [...left].filter((word) => right.has(word)).length
  return shared / Math.max(1, Math.min(left.size, right.size))
}

function bestSeedMatch(candidate: BuyerRecommendationCandidate, seeds: RecommendationSeed[]): number {
  return seeds.reduce((best, seed) => Math.max(best, similarity(candidate, seed)), 0)
}

function categoryCount(candidateCategory: string, seeds: RecommendationSeed[]): number {
  return seeds.filter((seed) => seed.category === candidateCategory).length
}

function proximity(distance: number | null | undefined): { score: number; reason: string | null } {
  if (distance === null || distance === undefined || !Number.isFinite(distance) || distance < 0) {
    return { score: 0, reason: null }
  }
  if (distance <= 2_000) return { score: 8, reason: 'Very close to your shared location' }
  if (distance <= 5_000) return { score: 6, reason: 'Nearby your shared location' }
  if (distance <= 15_000) return { score: 3, reason: 'Within your wider area' }
  if (distance <= 30_000) return { score: 1, reason: null }
  return { score: 0, reason: null }
}

/**
 * Rank only already-eligible public listings. Relevance and personal intent
 * lead; proximity, fresh inventory and a bounded exposure correction help
 * order useful choices. Exposure can never make an unrelated listing relevant.
 */
export function rankBuyerRecommendations(
  candidates: readonly BuyerRecommendationCandidate[],
  profile: BuyerRecommendationProfile = {},
  context: BuyerRecommendationContext = {},
): RankedBuyerRecommendation[] {
  const now = context.now ?? new Date()
  const personalization = context.personalization !== false
  const followed = new Set(personalization ? profile.followedShopIds ?? [] : [])
  const saved = personalization ? profile.savedProducts ?? [] : []
  const enquiries = personalization ? profile.recentEnquiries ?? [] : []
  const purchases = personalization ? profile.confirmedPurchases ?? [] : []
  const savedSearches = personalization ? profile.savedSearches ?? [] : []
  const interestScores = new Map<string, number>()

  if (personalization) {
    for (const interest of profile.categoryInterests ?? []) {
      const timestamp = new Date(interest.lastSelectedAt).getTime()
      if (!Number.isFinite(timestamp) || !Number.isFinite(interest.score) || interest.score <= 0) continue
      const days = Math.max(0, (now.getTime() - timestamp) / 86_400_000)
      const decayed = interest.score * Math.pow(0.5, days / 30)
      interestScores.set(interest.category, Math.max(interestScores.get(interest.category) ?? 0, decayed))
    }
  }

  const scored = candidates
    .filter((candidate) => candidate.id && candidate.userId && candidate.title)
    .map((candidate) => {
      const reasons: string[] = []
      let buyerIntent = 0
      let relationships = 0

      const interest = interestScores.get(candidate.category) ?? 0
      if (interest > 0) {
        buyerIntent += Math.min(12, interest * 0.55)
        if (interest >= 6) reasons.push('Matches a category you explore')
      }
      if (personalization && profile.preferredCategory === candidate.category) {
        buyerIntent += 2.5
      }

      const savedMatch = bestSeedMatch(candidate, saved)
      const savedCategoryMatches = categoryCount(candidate.category, saved)
      if (saved.length > 0 && (savedMatch >= 0.25 || savedCategoryMatches > 0)) {
        buyerIntent += Math.min(11, savedMatch * 8 + Math.min(3, savedCategoryMatches) * 2)
        reasons.push('Similar to a product you saved')
      }

      const purchaseMatch = bestSeedMatch(candidate, purchases)
      const purchaseCategoryMatches = categoryCount(candidate.category, purchases)
      if (purchases.length > 0 && (purchaseMatch >= 0.25 || purchaseCategoryMatches > 0)) {
        buyerIntent += Math.min(10, purchaseMatch * 6 + Math.min(2, purchaseCategoryMatches) * 2.5)
        reasons.push('Related to a purchase you confirmed')
      }

      const enquiryMatch = bestSeedMatch(candidate, enquiries)
      const enquiryCategoryMatches = categoryCount(candidate.category, enquiries)
      if (enquiries.length > 0 && (enquiryMatch >= 0.35 || enquiryCategoryMatches > 0)) {
        buyerIntent += Math.min(5, enquiryMatch * 3 + Math.min(2, enquiryCategoryMatches) * 1.5)
        reasons.push('Related to a product you asked about')
      }

      for (const search of savedSearches) {
        if (search.category && search.category === candidate.category) {
          buyerIntent += 3
          reasons.push('Matches a search you saved')
          break
        }
        const queryTokens = tokens(search.query ?? '')
        const candidateTokens = tokens([candidate.title, candidate.description, candidate.brand, candidate.model].filter(Boolean).join(' '))
        if (queryTokens.size > 0 && [...queryTokens].some((token) => candidateTokens.has(token))) {
          buyerIntent += 2
          reasons.push('Matches a search you saved')
          break
        }
      }
      buyerIntent = Math.min(24, buyerIntent)

      if (followed.has(candidate.userId)) {
        relationships += 5
        reasons.push('From a shop you follow')
      }

      const near = proximity(candidate.distanceMeters)
      const freshness = 8 * Math.exp(-ageDays(candidate.refreshedAt, now) / 14)
      const impressions = Math.max(0, candidate.sellerImpressions7d ?? 0)
      const newShop = (candidate.sellerAgeDays ?? Infinity) <= 30
      // This seller-level correction is deliberately capped. It reduces the
      // rich-get-richer effect without promoting an irrelevant product.
      const exposureFairness = clamp(6 - Math.log1p(impressions) * 1.25 + (newShop ? 1.5 : 0), 0, 7)
      const confirmedOutcomes = Math.min(2.5, Math.log1p(Math.max(0, candidate.buyerConfirmedSales90d ?? 0)) * 0.9)
      if (newShop) reasons.push('A newer shop to discover')
      if (near.reason) reasons.push(near.reason)
      if (freshness >= 5.5) reasons.push('Recently updated')

      return {
        candidate,
        score: buyerIntent + relationships + near.score + freshness + exposureFairness + confirmedOutcomes,
        reasons: [...new Set(reasons)].slice(0, 3),
        scoreBreakdown: {
          buyerIntent,
          relationships,
          proximity: near.score,
          freshness,
          exposureFairness,
          confirmedOutcomes,
        },
      }
    })
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))

  // Interleave sellers after scoring, preserving each seller's internal order.
  // A small daily rotation changes tie-near ordering without randomising relevance.
  const bySeller = new Map<string, typeof scored>()
  for (const item of scored) {
    const group = bySeller.get(item.candidate.userId) ?? []
    group.push(item)
    bySeller.set(item.candidate.userId, group)
  }
  const sellers = [...bySeller.entries()].sort(
    ([sellerA, a], [sellerB, b]) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0) || sellerA.localeCompare(sellerB),
  )
  if (sellers.length > 1) {
    const rotation = Math.max(0, Math.trunc(context.rotationBucket ?? 0)) % Math.min(sellers.length, 5)
    sellers.push(...sellers.splice(0, rotation))
  }

  const output: RankedBuyerRecommendation[] = []
  const limit = Math.max(1, Math.min(24, Math.trunc(context.limit ?? 12)))
  for (let round = 0; output.length < limit; round += 1) {
    let added = false
    for (const [, items] of sellers) {
      const item = items[round]
      if (!item) continue
      output.push(item)
      added = true
      if (output.length >= limit) break
    }
    if (!added) break
  }
  return output
}
