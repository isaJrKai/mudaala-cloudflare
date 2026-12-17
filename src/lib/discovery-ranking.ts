/**
 * Explainable candidate ranking for the Mudaala discovery feed.
 * Scores use marketplace context and measured listing/shop signals.
 * Buyer affinity is optional, private, additive and strictly bounded.
 */
import { scoreBuyerAffinity, type BuyerAffinityProfile } from './buyer-affinity'
import { scoreShopNicheAffinity, type ShopNicheProfile } from './shop-niche'
import { findTaxonomyNode } from './product-taxonomy'
export interface DiscoveryCandidate {
  id: string
  userId: string
  category: string
  type?: string
  title: string
  description?: string | null
  brand?: string | null
  model?: string | null
  attributes?: unknown
  taxonomyId?: string | null
  price?: number | null
  currency?: string | null
  unit?: string | null
  availabilityStatus?: string | null
  authenticatedEnquiries90d?: number
  buyerConfirmedSales90d?: number
  county?: string | null
  area?: string | null
  publishedAt: Date
  refreshedAt?: Date
  viewCount?: number
  views7d?: number
  callClicks7d?: number
  whatsappClicks7d?: number
  shareClicks7d?: number
  exposureCount7d?: number
  isNewShop?: boolean
}

export interface DiscoveryContext {
  now?: Date
  category?: string
  query?: string
  county?: string
  area?: string
  excludeListingIds?: readonly string[]
  limit?: number
  /** Stable bucket supplied by the caller for repeatable page rotation. */
  rotationBucket?: number
  /** Derived from the authenticated buyer's existing saved/selected records. */
  buyerProfile?: BuyerAffinityProfile
  /** Enables Pulse-only operational availability and aggregate outcome signals. */
  operationalSignalsEnabled?: boolean
  /** Derived from a bounded aggregate of each candidate shop's active public catalogue. */
  shopNicheProfiles?: ReadonlyMap<string, ShopNicheProfile>
}

export interface RankedDiscoveryCandidate {
  candidate: DiscoveryCandidate
  score: number
  reasons: string[]
  scoreBreakdown: {
    relevance: number
    freshness: number
    engagement: number
    locality: number
    exposureBalance: number
    personalisation: number
    shopNiche: number
    serviceFit: number
    outcomeEvidence: number
  }
}

const STOP_WORDS = new Set(['the','and','for','with','from','this','that','your','you','are','was','new','good','best','nice','quality','available','sale','sell','buy','item','items','product','products','price','cheap','only','call','whatsapp','contact','delivery','per','each','other','condition','used','use','one'])

function tokens(value: string): Set<string> {
  return new Set(value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3 && !STOP_WORDS.has(word)))
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function ageHours(date: Date, now: Date): number {
  return Math.max(0, (now.getTime() - date.getTime()) / 3_600_000)
}

function normalizedPlace(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase()
}

/** Small operational fit from explicit stock status and declared service coverage. */
export function scoreServiceFit(
  candidate: Pick<DiscoveryCandidate, 'availabilityStatus' | 'attributes' | 'taxonomyId'>,
  context: Pick<DiscoveryContext, 'area' | 'county'>,
): number {
  let score = 0
  if (candidate.availabilityStatus === 'IN_STOCK') score += 0.3
  else if (candidate.availabilityStatus === 'AVAILABLE_ON_ORDER') score += 0.15
  else if (candidate.availabilityStatus === 'OUT_OF_STOCK') score -= 0.8

  const attributes = candidate.attributes
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) {
    return clamp(score, -0.8, 0.8)
  }

  const record = attributes as Record<string, unknown>
  const taxonomyAttributes = candidate.taxonomyId
    ? findTaxonomyNode(candidate.taxonomyId)?.attributes ?? []
    : []
  // Only use coverage fields explicitly defined by this product/service leaf.
  const coverageKeys = taxonomyAttributes
    .filter((attribute) => attribute.key === 'serviceArea' || attribute.key === 'coverageArea')
    .map((attribute) => attribute.key)
  const coverage: string[] = []
  for (const key of coverageKeys) {
    const value = record[key]
    if (typeof value !== 'string') continue
    coverage.push(...value.split(/[,;|]+/).map(normalizedPlace).filter(Boolean))
  }
  if (coverage.length === 0) return clamp(score, -0.8, 0.8)

  const area = normalizedPlace(context.area)
  const county = normalizedPlace(context.county)
  if (area && coverage.includes(area)) score += 0.5
  else if (county && coverage.includes(county)) score += 0.35
  return clamp(score, -0.8, 0.8)
}

/** Bounded listing-level outcome evidence; confirmed purchases outweigh enquiries. */
export function scoreDiscoveryOutcomeEvidence(
  candidate: Pick<DiscoveryCandidate, 'authenticatedEnquiries90d' | 'buyerConfirmedSales90d'>,
): number {
  const enquiries = Math.max(0, Math.trunc(candidate.authenticatedEnquiries90d ?? 0))
  const purchases = Math.max(0, Math.trunc(candidate.buyerConfirmedSales90d ?? 0))
  return Math.min(1.6, Math.log1p(enquiries) * 0.12 + Math.log1p(purchases) * 0.58)
}

export function rankDiscoveryCandidates(
  candidates: readonly DiscoveryCandidate[],
  context: DiscoveryContext = {},
): RankedDiscoveryCandidate[] {
  const now = context.now ?? new Date()
  const excluded = new Set(context.excludeListingIds ?? [])
  const queryTokens = tokens(context.query ?? '')
  const scored = candidates
    .filter((candidate) => candidate.id && candidate.userId && !excluded.has(candidate.id))
    .map((candidate) => {
      // Plain Browse has no text query, so tokenizing every title and description
      // only burns Worker CPU without affecting its relevance score.
      const overlap = queryTokens.size === 0
        ? 0
        : [...queryTokens].filter((token) => tokens(candidate.title + ' ' + (candidate.description ?? '')).has(token)).length
      const relevance = context.query
        ? clamp(overlap / Math.max(1, queryTokens.size), 0, 1) * 40 + (context.category === candidate.category ? 8 : 0)
        : (context.category === candidate.category ? 32 : 0)
      const age = ageHours(candidate.refreshedAt ?? candidate.publishedAt, now)
      const freshness = 18 * Math.exp(-age / (24 * 7))
      const views = Math.max(0, candidate.views7d ?? candidate.viewCount ?? 0)
      const contacts = Math.max(0, candidate.callClicks7d ?? 0) + Math.max(0, candidate.whatsappClicks7d ?? 0)
      const shares = Math.max(0, candidate.shareClicks7d ?? 0)
      // Contacts matter more than passive views. Log-scaled values limit gaming.
      const engagement = clamp(Math.log1p(contacts) * 3.5 + Math.log1p(shares) * 1.4 + Math.log1p(views) * 0.45, 0, 18)
      const locality = context.area && candidate.area?.toLowerCase() === context.area.toLowerCase()
        ? 9
        : context.county && candidate.county?.toLowerCase() === context.county.toLowerCase() ? 5 : 0
      const exposure = Math.max(0, candidate.exposureCount7d ?? 0)
      const exposureBalance = clamp(9 - Math.log1p(exposure) * 2.2 + (candidate.isNewShop ? 3 : 0), 0, 10)
      const affinity = context.buyerProfile && !context.query && !context.category
        ? scoreBuyerAffinity(candidate, context.buyerProfile)
        : { score: 0, reasons: [] as string[] }
      const shopNiche = context.buyerProfile && context.shopNicheProfiles && candidate.type !== 'REQUEST' && !context.query && !context.category
        ? scoreShopNicheAffinity(candidate, context.buyerProfile, context.shopNicheProfiles).score
        : 0
      const personalisation = Math.min(8.5, affinity.score + shopNiche)
      // Operational stock, coverage and conversion signals describe offers.
      // Buyer request listings must not inherit seller-performance boosts.
      const operationalOffer = context.operationalSignalsEnabled === true && candidate.type === 'OFFER'
      const serviceFit = operationalOffer ? scoreServiceFit(candidate, context) : 0
      const outcomeEvidence = operationalOffer ? scoreDiscoveryOutcomeEvidence(candidate) : 0
      const score = relevance + freshness + engagement + locality + exposureBalance + personalisation + serviceFit + outcomeEvidence
      const reasons: string[] = []
      if (context.query && overlap > 0) reasons.push('Matches your search')
      if (context.category === candidate.category) reasons.push('In your selected category')
      if (locality > 0) reasons.push('Available near you')
      if (candidate.isNewShop) reasons.push('Discover a newer shop')
      if (contacts > 0) reasons.push('Buyers are contacting this seller')
      reasons.push(...affinity.reasons)
      if (shopNiche >= 0.2) reasons.push('From a shop with a strong match in this product niche')
      if (context.operationalSignalsEnabled === true) {
        if (candidate.availabilityStatus === 'IN_STOCK') reasons.push('Marked in stock')
        if (candidate.availabilityStatus === 'AVAILABLE_ON_ORDER') reasons.push('Available on order')
        if (serviceFit >= 0.35 && (context.area || context.county)) reasons.push('Declared service coverage matches your area')
        if ((candidate.buyerConfirmedSales90d ?? 0) > 0) reasons.push('Buyers have confirmed purchases from this listing')
        else if ((candidate.authenticatedEnquiries90d ?? 0) > 0) reasons.push('Has received enquiries from signed-in buyers')
      }
      return {
        candidate,
        score,
        reasons,
        scoreBreakdown: { relevance, freshness, engagement, locality, exposureBalance, personalisation, shopNiche, serviceFit, outcomeEvidence },
      }
    })
    .filter((item) => !context.query || item.scoreBreakdown.relevance >= 8)
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))

  // Group score-sorted candidates by seller, then take one product per shop
  // per round. This preserves a meaningful relevance order while avoiding a
  // repeated full-array sort for every result as the catalogue grows.
  const bySeller = new Map<string, RankedDiscoveryCandidate[]>()
  for (const item of scored) {
    const group = bySeller.get(item.candidate.userId) ?? []
    group.push(item)
    bySeller.set(item.candidate.userId, group)
  }
  const sellers = [...bySeller.entries()].sort(
    ([sellerA, productsA], [sellerB, productsB]) =>
      (productsB[0]?.score ?? 0) - (productsA[0]?.score ?? 0) || sellerA.localeCompare(sellerB),
  )
  const bucket = Math.max(0, Math.trunc(context.rotationBucket ?? 0))
  if (sellers.length > 1) {
    const rotation = bucket % Math.min(sellers.length, 5)
    sellers.push(...sellers.splice(0, rotation))
  }
  const output: RankedDiscoveryCandidate[] = []
  const limit = Math.max(1, Math.min(Math.trunc(context.limit ?? 24), scored.length || 1))
  for (let round = 0; output.length < limit; round += 1) {
    let added = false
    for (const [, products] of sellers) {
      const item = products[round]
      if (!item) continue
      output.push(item)
      added = true
      if (output.length >= limit) break
    }
    if (!added) break
  }
  return output
}
