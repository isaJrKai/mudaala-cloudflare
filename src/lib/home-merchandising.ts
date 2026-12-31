/**
 * African-aware home and hero merchandising.
 *
 * Policy weights are versioned starting priors, not a trained or calibrated
 * model. Missing evidence remains neutral/unknown. A shop pin is not proof
 * of delivery coverage and a seller-entered price is not proof of a bargain.
 */
import { assessListingAvailability, type ListingAvailabilityStatus } from './catalogue-truth'

export const HOME_MERCHANDISING_POLICY_VERSION = 'african-home-v1'
export const HERO_MERCHANDISING_POLICY_VERSION = 'african-hero-v1'
export const HOME_EXPLORATION_POLICY_VERSION = 'controlled-exploration-v1'

export const HOME_SURFACE_WEIGHTS = Object.freeze({
  intentFit: 0.28, preferenceFit: 0.10, availabilityConfidence: 0.15,
  fulfilmentSuitability: 0.15, valueClarity: 0.12, informationQuality: 0.08,
  merchantEvidence: 0.06, freshness: 0.03, novelty: 0.03,
})
export const HERO_SURFACE_WEIGHTS = Object.freeze({
  intentFit: 0.28, availabilityConfidence: 0.15, fulfilmentSuitability: 0.16,
  valueClarity: 0.15, informationQuality: 0.10, merchantEvidence: 0.07,
  freshness: 0.05, novelty: 0.04,
})

export interface HomeMerchandisingCandidate {
  id: string
  userId: string
  title: string
  category: string
  description?: string | null
  taxonomyId?: string | null
  brand?: string | null
  model?: string | null
  attributes?: Readonly<Record<string, unknown>> | null
  hasPhoto: boolean
  price: number | null
  currency: string | null
  unit?: string | null
  availabilityStatus?: ListingAvailabilityStatus | string | null
  availabilityUpdatedAt?: Date | string | null
  refreshedAt: Date | string
  publishedAt?: Date | string
  sellerAgeDays?: number
  sellerImpressions7d?: number
  /** Fifth-slot Spotlight exposure only; the comparison uses a consistent position bucket. */
  spotlightImpressions7d?: number
  spotlightOpens7d?: number
  buyerConfirmedSales90d?: number
  buyerIntentScore?: number
  relationshipScore?: number
  /** Populate only from explicit serviceability evidence, never map proximity. */
  fulfilmentSuitability?: number | null
  /** Optional only when a canonical product relationship is genuinely known. */
  productKey?: string | null
}
export interface HomeMerchandisingContext { now?: Date; personalization?: boolean }
export interface HomeMerchandisingFeatures {
  intentFit: number; preferenceFit: number; availabilityConfidence: number
  fulfilmentSuitability: number; valueClarity: number; informationQuality: number
  merchantEvidence: number; freshness: number; novelty: number
}
export interface HomeMerchandisingScore {
  homeScore: number; heroScore: number; explorationScore: number; heroEligible: boolean
  opportunityDeficit: number
  availabilityKind: 'UNKNOWN' | 'FRESH' | 'STALE'
  availabilityStatus: ListingAvailabilityStatus
  features: HomeMerchandisingFeatures
}
export interface HomeRankedCandidate<T extends { id: string; userId: string; productKey?: string | null }> extends HomeMerchandisingScore {
  candidate: T
  baseScore: number
}
export interface HomeMerchandisingComposition<T extends { id: string; userId: string; productKey?: string | null }> {
  hero: HomeRankedCandidate<T> | null
  items: HomeRankedCandidate<T>[]
  exploration: HomeRankedCandidate<T> | null
}

function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.max(minimum, Math.min(maximum, Number.isFinite(value) ? value : minimum))
}
function ageDays(value: Date | string | null | undefined, now: Date): number {
  if (value == null) return 365
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(timestamp) ? Math.max(0, (now.getTime() - timestamp) / 86_400_000) : 365
}
function attributeCount(value: Readonly<Record<string, unknown>> | null | undefined): number {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0
  return Object.keys(value).filter((key) => value[key] !== null && value[key] !== undefined && String(value[key]).trim() !== '').length
}
function hasValidDeclaredPrice(candidate: Pick<HomeMerchandisingCandidate, 'price' | 'currency'>): boolean {
  return typeof candidate.price === 'number' && Number.isFinite(candidate.price) && candidate.price > 0
    && typeof candidate.currency === 'string' && /^[A-Z]{3}$/.test(candidate.currency)
}
function priceClarity(candidate: HomeMerchandisingCandidate): number {
  if (!hasValidDeclaredPrice(candidate)) return 0.2
  return candidate.unit?.trim() ? 0.92 : 0.72
}
function informationQuality(candidate: HomeMerchandisingCandidate): number {
  const title = candidate.title.trim().length >= 5 ? 0.24 : 0.08
  const category = candidate.category.trim() ? 0.12 : 0
  const descriptionLength = candidate.description?.trim().length ?? 0
  const description = descriptionLength >= 60 ? 0.18 : descriptionLength >= 20 ? 0.08 : 0
  const photo = candidate.hasPhoto ? 0.18 : 0
  const taxonomy = candidate.taxonomyId?.trim() ? 0.08 : 0
  const attributes = Math.min(3, attributeCount(candidate.attributes)) * (0.08 / 3)
  const identity = candidate.brand?.trim() || candidate.model?.trim() ? 0.04 : 0
  const price = hasValidDeclaredPrice(candidate) ? 0.08 : 0
  return clamp(title + category + description + photo + taxonomy + attributes + identity + price)
}
function availabilityConfidence(status: ListingAvailabilityStatus, kind: 'UNKNOWN' | 'FRESH' | 'STALE'): number {
  if (status === 'OUT_OF_STOCK') return 0
  if (kind === 'STALE') return 0.2
  if (kind === 'UNKNOWN') return 0.4
  if (status === 'IN_STOCK') return 0.98
  if (status === 'AVAILABLE_ON_ORDER') return 0.74
  return 0.4
}

export function isHomeHeroEligible(
  candidate: Pick<HomeMerchandisingCandidate, 'title' | 'category' | 'description' | 'hasPhoto' | 'price' | 'currency' | 'availabilityStatus' | 'availabilityUpdatedAt'>,
  now: Date = new Date(),
): boolean {
  const evidence = assessListingAvailability({ status: candidate.availabilityStatus, updatedAt: candidate.availabilityUpdatedAt, category: candidate.category, now })
  return evidence.status !== 'OUT_OF_STOCK'
    && candidate.title.trim().length >= 5
    && candidate.category.trim().length > 0
    && hasValidDeclaredPrice(candidate)
    && (candidate.hasPhoto || (candidate.description?.trim().length ?? 0) >= 60)
}

export function homeAvailabilityMessage(
  candidate: Pick<HomeMerchandisingCandidate, 'availabilityStatus' | 'availabilityUpdatedAt' | 'category'>,
  now: Date = new Date(),
): string {
  const evidence = assessListingAvailability({ status: candidate.availabilityStatus, updatedAt: candidate.availabilityUpdatedAt, category: candidate.category, now })
  if (evidence.status === 'OUT_OF_STOCK') return 'The seller reports this item is out of stock'
  if (evidence.kind === 'UNKNOWN') return 'Availability has not been confirmed by the shop'
  if (evidence.kind === 'STALE') return 'The seller’s availability update may be out of date'
  if (evidence.status === 'AVAILABLE_ON_ORDER') return 'The seller recently reported this is available on order'
  return 'The seller recently reported this is in stock'
}

export function scoreHomeMerchandising(candidate: HomeMerchandisingCandidate, context: HomeMerchandisingContext = {}): HomeMerchandisingScore {
  const now = context.now ?? new Date()
  const evidence = assessListingAvailability({ status: candidate.availabilityStatus, updatedAt: candidate.availabilityUpdatedAt, category: candidate.category, now })
  const availability = availabilityConfidence(evidence.status, evidence.kind)
  const sales = Math.max(0, candidate.buyerConfirmedSales90d ?? 0)
  const impressions = Math.max(0, candidate.sellerImpressions7d ?? 0)
  const buyerIntent = context.personalization === false ? 0 : Math.max(0, candidate.buyerIntentScore ?? 0)
  const relationships = context.personalization === false ? 0 : Math.max(0, candidate.relationshipScore ?? 0)
  const features: HomeMerchandisingFeatures = {
    intentFit: clamp(0.5 + buyerIntent / 48),
    preferenceFit: context.personalization === false ? 0.5 : clamp(0.5 + buyerIntent / 60 + relationships / 10),
    availabilityConfidence: availability,
    fulfilmentSuitability: candidate.fulfilmentSuitability == null ? 0.5 : clamp(candidate.fulfilmentSuitability),
    valueClarity: priceClarity(candidate),
    informationQuality: informationQuality(candidate),
    merchantEvidence: 0.5 + 0.5 * (sales / (sales + 5)),
    freshness: clamp(Math.exp(-ageDays(candidate.refreshedAt, now) / 21)),
    novelty: clamp(0.55 * Math.exp(-ageDays(candidate.publishedAt ?? candidate.refreshedAt, now) / 30)
      + 0.45 * Math.exp(-Math.max(0, candidate.sellerAgeDays ?? 3650) / 90)),
  }
  const homeScore = Object.entries(HOME_SURFACE_WEIGHTS).reduce((sum, [key, weight]) =>
    sum + features[key as keyof HomeMerchandisingFeatures] * weight, 0)
  const heroScore = Object.entries(HERO_SURFACE_WEIGHTS).reduce((sum, [key, weight]) =>
    sum + features[key as keyof HomeMerchandisingFeatures] * weight, 0)
  // Beta(1, 19) is a conservative 5% starting prior, not a learned Mudaala CTR.
  // Its posterior uncertainty gives genuinely under-observed items a bounded UCB lift.
  const recordedImpressions = Math.max(0, candidate.spotlightImpressions7d ?? 0)
  const spotlightOpens = Math.max(0, candidate.spotlightOpens7d ?? 0)
  // A fast card open can arrive before the one-second impression beacon; count it as an implied view.
  const spotlightImpressions = Math.max(recordedImpressions, spotlightOpens)
  const posteriorMean = (spotlightOpens + 1) / (spotlightImpressions + 20)
  const posteriorDeviation = Math.sqrt(posteriorMean * (1 - posteriorMean) / (spotlightImpressions + 21))
  const uncertaintyBonus = Math.min(0.045, 1.5 * posteriorDeviation)
  const observedResponseLift = clamp((posteriorMean - 0.05) * 0.25, -0.025, 0.025)
  const explorationScore = homeScore
    + uncertaintyBonus
    + observedResponseLift
    + 0.015 * clamp(1 / (1 + Math.log1p(impressions)))
    + 0.01 * features.novelty
  return {
    homeScore, heroScore, explorationScore, heroEligible: isHomeHeroEligible(candidate, now),
    opportunityDeficit: clamp(1 / (1 + Math.log1p(impressions))),
    availabilityKind: evidence.kind, availabilityStatus: evidence.status, features,
  }
}

/** Exploitation stays relevance-ranked; only the reserved exploration slot uses bounded uncertainty and seller opportunity. */
export function composeHomeMerchandising<T extends { id: string; userId: string; productKey?: string | null }>(
  candidates: readonly HomeRankedCandidate<T>[],
  options: { limit?: number; preferredHeroId?: string | null; excludedIds?: readonly string[]; explorationEnabled?: boolean } = {},
): HomeMerchandisingComposition<T> {
  const limit = Math.max(1, Math.min(18, Math.trunc(options.limit ?? 12)))
  const excluded = new Set(options.excludedIds ?? [])
  const unique = new Map<string, HomeRankedCandidate<T>>()
  for (const item of candidates) if (!excluded.has(item.candidate.id) && !unique.has(item.candidate.id)) unique.set(item.candidate.id, item)
  const sorted = [...unique.values()].sort((a, b) =>
    b.homeScore - a.homeScore || b.opportunityDeficit - a.opportunityDeficit
      || b.baseScore - a.baseScore || a.candidate.id.localeCompare(b.candidate.id))
  const heroPool = sorted.filter((item) => item.heroEligible).sort((a, b) =>
    b.heroScore - a.heroScore || b.opportunityDeficit - a.opportunityDeficit
      || b.baseScore - a.baseScore || a.candidate.id.localeCompare(b.candidate.id))
  const hero = (options.preferredHeroId ? heroPool.find((item) => item.candidate.id === options.preferredHeroId) : undefined)
    ?? heroPool[0] ?? null
  const selectedIds = new Set<string>(hero ? [hero.candidate.id] : [])
  const selectedProducts = new Set<string>(hero?.candidate.productKey ? [hero.candidate.productKey] : [])
  const sellerCounts = new Map<string, number>()
  if (hero) sellerCounts.set(hero.candidate.userId, 1)
  const sellerCount = new Set(sorted.map((item) => item.candidate.userId)).size
  const hasPhoto = (item: HomeRankedCandidate<T>) => Boolean((item.candidate as T & { hasPhoto?: boolean }).hasPhoto)
  const items: HomeRankedCandidate<T>[] = []
  let exploration: HomeRankedCandidate<T> | null = null
  while (items.length < limit) {
    const position = items.length + (hero ? 1 : 0)
    const cap = position < 4 && sellerCount >= 4 ? 1 : position < 12 && sellerCount >= 6 ? 2 : Number.POSITIVE_INFINITY
    const eligible = sorted.filter((item) => {
      if (selectedIds.has(item.candidate.id)) return false
      if (item.candidate.productKey && selectedProducts.has(item.candidate.productKey)) return false
      return (sellerCounts.get(item.candidate.userId) ?? 0) < cap
    })
    let next: HomeRankedCandidate<T> | undefined = eligible[0]
    const visibleCardCount = (hero && hasPhoto(hero) ? 1 : 0) + items.filter(hasPhoto).length
    if (options.explorationEnabled && !exploration && visibleCardCount === 4 && eligible.length > 1) {
      const visibleEligible = eligible.filter((item) => item.heroEligible && hasPhoto(item))
      const strongestVisible = visibleEligible[0]
      const relevanceFloor = strongestVisible ? Math.max(0.42, strongestVisible.homeScore - 0.14) : 1
      const exploratory = visibleEligible.slice(1).filter((item) => item.homeScore >= relevanceFloor)
        .sort((a, b) => b.explorationScore - a.explorationScore
          || b.opportunityDeficit - a.opportunityDeficit
          || b.baseScore - a.baseScore
          || a.candidate.id.localeCompare(b.candidate.id))[0]
      if (exploratory) {
        next = exploratory
        exploration = exploratory
      }
    }
    next ??= sorted.find((item) => !selectedIds.has(item.candidate.id)
      && (!item.candidate.productKey || !selectedProducts.has(item.candidate.productKey)))
    if (!next) break
    selectedIds.add(next.candidate.id)
    if (next.candidate.productKey) selectedProducts.add(next.candidate.productKey)
    sellerCounts.set(next.candidate.userId, (sellerCounts.get(next.candidate.userId) ?? 0) + 1)
    items.push(next)
  }
  return { hero, items, exploration }
}
