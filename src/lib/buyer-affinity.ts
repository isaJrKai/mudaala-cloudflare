import type { Prisma } from '@prisma/client'
import { effectiveCategoryInterestScore } from './category-interest'
import { taxonomyAncestors } from './product-taxonomy'

export interface BuyerCategoryInterestInput {
  category: string
  score: number
  lastSelectedAt: Date | string
}

export interface BuyerAffinitySnapshotSource {
  category: string
  taxonomyId?: string | null
  shopOwnerId?: string | null
  brand: string | null
  model: string | null
  attributes: unknown
  price?: number | null
  currency?: string | null
  unit?: string | null
}

export interface BuyerAffinitySnapshot {
  version: 4
  category: string
  taxonomyId: string | null
  shopOwnerId: string | null
  brand: string | null
  model: string | null
  attributes: string[]
  priceAmount: number | null
  currency: string
  unit: string | null
}

export interface BuyerSavedProductInput {
  createdAt: Date
  affinitySnapshot: unknown
}

export interface BuyerAffinityProfileInput {
  categoryInterests: readonly BuyerCategoryInterestInput[]
  savedProducts: readonly BuyerSavedProductInput[]
  followedShopIds: readonly string[]
  /** Shops with a completed sale explicitly confirmed by this buyer. */
  confirmedShopIds?: readonly string[]
  now: Date
}

export interface BuyerAffinityCandidate {
  userId: string
  category: string
  taxonomyId?: string | null
  brand?: string | null
  model?: string | null
  attributes?: unknown
  price?: number | null
  currency?: string | null
  unit?: string | null
}

export interface BuyerPriceAnchor {
  amount: number
  weight: number
}

export interface BuyerAffinityProfile {
  readonly categoryScores: ReadonlyMap<string, number>
  readonly taxonomyScores: ReadonlyMap<string, number>
  readonly shopScores: ReadonlyMap<string, number>
  readonly brandScores: ReadonlyMap<string, number>
  readonly modelScores: ReadonlyMap<string, number>
  readonly attributeScores: ReadonlyMap<string, number>
  readonly followedShopIds: ReadonlySet<string>
  readonly confirmedShopIds: ReadonlySet<string>
  /** Save-time prices keyed by exact taxonomy leaf, currency and unit. */
  readonly priceAnchors: ReadonlyMap<string, readonly BuyerPriceAnchor[]>
}

export interface BuyerAffinityResult {
  score: number
  reasons: string[]
}

const SAVED_SIGNAL_HALF_LIFE_DAYS = 45
const CATEGORY_SCORE_CAP = 2.5
const TAXONOMY_SCORE_CAP = 2.5
const BRAND_SCORE_CAP = 2
const MODEL_SCORE_CAP = 2.2
const ATTRIBUTE_SCORE_CAP = 1.2
const TOTAL_ATTRIBUTE_SCORE_CAP = 1.8
// Leave room for a separate shop-niche match in the final 8.5-point budget.
const TOTAL_PERSONALISATION_SCORE_CAP = 7
const MAX_PROFILE_ATTRIBUTE_VALUES = 128
const MAX_SNAPSHOT_ATTRIBUTE_VALUES = 32
const FOLLOWED_SHOP_BOOST = 0.9
const SAVED_SHOP_BOOST = 0.35
const SAVED_SHOP_SCORE_CAP = 1.2
const TAXONOMY_DEPTH_WEIGHTS = [1, 0.35, 0.12] as const
const CANDIDATE_PATH_WEIGHTS = [1, 0.45, 0.18] as const

export function normalizeAffinityValue(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function scopedKey(scope: string, value: string): string {
  return normalizeAffinityValue(scope) + '\u001f' + normalizeAffinityValue(value)
}

function priceScopeKey(scope: string, currency: string, unit: string | null): string {
  return scopedKey(scope, currency + '\u001f' + (unit || 'each'))
}

function addCappedScore(
  scores: Map<string, number>,
  rawKey: string | null | undefined,
  amount: number,
  cap: number,
): void {
  if (!rawKey || !Number.isFinite(amount) || amount <= 0) return
  const key = normalizeAffinityValue(rawKey)
  if (!key) return
  scores.set(key, Math.min(cap, (scores.get(key) ?? 0) + amount))
}

function readScalarAttributePairs(attributes: unknown): string[] {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return []

  return Object.entries(attributes as Record<string, unknown>)
    .slice(0, MAX_SNAPSHOT_ATTRIBUTE_VALUES)
    .flatMap(([rawKey, rawValue]) => {
      if (typeof rawValue !== 'string' && typeof rawValue !== 'number') return []
      if (typeof rawValue === 'number' && !Number.isFinite(rawValue)) return []
      const key = normalizeAffinityValue(rawKey.replace(/([a-z0-9])([A-Z])/g, '$1 $2').slice(0, 80))
      const value = normalizeAffinityValue(String(rawValue).slice(0, 120))
      return key && value ? [key + ':' + value] : []
    })
}

/**
 * Capture the product niche and its category-specific facets at save time.
 * Facets are later scoped to this taxonomy leaf so, for example, a clothing
 * "size" preference cannot leak into appliance capacity or food pack size.
 */
export function createBuyerAffinitySnapshot(
  source: BuyerAffinitySnapshotSource,
): Prisma.InputJsonObject {
  return {
    version: 4,
    category: normalizeAffinityValue(source.category.slice(0, 120)),
    taxonomyId: source.taxonomyId ? source.taxonomyId.slice(0, 120) : null,
    shopOwnerId: source.shopOwnerId ? source.shopOwnerId.slice(0, 128) : null,
    brand: source.brand ? normalizeAffinityValue(source.brand.slice(0, 120)) || null : null,
    model: source.model ? normalizeAffinityValue(source.model.slice(0, 120)) || null : null,
    attributes: readScalarAttributePairs(source.attributes),
    priceAmount: typeof source.price === 'number' && Number.isFinite(source.price) && source.price > 0
      ? Math.min(source.price, 1_000_000_000_000)
      : null,
    currency: typeof source.currency === 'string' && /^[A-Za-z]{3}$/.test(source.currency.trim())
      ? source.currency.trim().toUpperCase()
      : 'UGX',
    unit: typeof source.unit === 'string' && source.unit.trim()
      ? normalizeAffinityValue(source.unit.slice(0, 60))
      : null,
  }
}

function parseBuyerAffinitySnapshot(value: unknown): BuyerAffinitySnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const snapshot = value as Record<string, unknown>
  // Version 1 is accepted for forward compatibility with any isolated preview
  // data created before taxonomy-aware snapshots were introduced.
  if (
    (snapshot.version !== 1 && snapshot.version !== 2 && snapshot.version !== 3 && snapshot.version !== 4)
    || typeof snapshot.category !== 'string'
    || (snapshot.brand !== null && typeof snapshot.brand !== 'string')
    || (snapshot.model !== null && typeof snapshot.model !== 'string')
    || !Array.isArray(snapshot.attributes)
  ) return null

  return {
    version: 4,
    category: normalizeAffinityValue(snapshot.category.slice(0, 120)),
    taxonomyId: typeof snapshot.taxonomyId === 'string' ? snapshot.taxonomyId.slice(0, 120) : null,
    shopOwnerId: typeof snapshot.shopOwnerId === 'string' ? snapshot.shopOwnerId.slice(0, 128) : null,
    brand: typeof snapshot.brand === 'string' ? normalizeAffinityValue(snapshot.brand.slice(0, 120)) : null,
    model: typeof snapshot.model === 'string' ? normalizeAffinityValue(snapshot.model.slice(0, 120)) : null,
    attributes: snapshot.attributes
      .slice(0, MAX_SNAPSHOT_ATTRIBUTE_VALUES)
      .filter((pair): pair is string => typeof pair === 'string' && pair.length <= 240 && pair.includes(':')),
    priceAmount: typeof snapshot.priceAmount === 'number' && Number.isFinite(snapshot.priceAmount) && snapshot.priceAmount > 0
      ? Math.min(snapshot.priceAmount, 1_000_000_000_000)
      : null,
    currency: typeof snapshot.currency === 'string' && /^[A-Za-z]{3}$/.test(snapshot.currency.trim())
      ? snapshot.currency.trim().toUpperCase()
      : 'UGX',
    unit: typeof snapshot.unit === 'string' && snapshot.unit.trim()
      ? normalizeAffinityValue(snapshot.unit.slice(0, 60))
      : null,
  }
}

function recencyWeight(createdAt: Date, now: Date): number {
  const timestamp = createdAt.getTime()
  if (!Number.isFinite(timestamp)) return 0
  const ageDays = Math.max(0, (now.getTime() - timestamp) / 86_400_000)
  if (ageDays > SAVED_SIGNAL_HALF_LIFE_DAYS * 2) return 0
  return Math.pow(0.5, ageDays / SAVED_SIGNAL_HALF_LIFE_DAYS)
}

function addTaxonomyPathEvidence(
  taxonomyScores: Map<string, number>,
  taxonomyId: string,
  amount: number,
): void {
  const path = taxonomyAncestors(taxonomyId)
  path.forEach((node, index) => {
    const distanceFromLeaf = path.length - index - 1
    const depthWeight = TAXONOMY_DEPTH_WEIGHTS[distanceFromLeaf]
      ?? TAXONOMY_DEPTH_WEIGHTS[TAXONOMY_DEPTH_WEIGHTS.length - 1]
    addCappedScore(taxonomyScores, node.id, amount * depthWeight, TAXONOMY_SCORE_CAP)
  })
}

/**
 * Build an overlapping, hierarchical buyer representation.
 *
 * A saved leaf contributes most strongly to that leaf, less to its parent,
 * and only weakly to the root. This lets related subsets connect without
 * pretending that every item in the same broad category is interchangeable.
 */
export function buildBuyerAffinityProfile(input: BuyerAffinityProfileInput): BuyerAffinityProfile {
  const categoryScores = new Map<string, number>()
  const taxonomyScores = new Map<string, number>()
  const shopScores = new Map<string, number>()
  const brandScores = new Map<string, number>()
  const modelScores = new Map<string, number>()
  const attributeScores = new Map<string, number>()
  const priceAnchors = new Map<string, BuyerPriceAnchor[]>()

  for (const interest of input.categoryInterests.slice(0, 32)) {
    const selectedAt = interest.lastSelectedAt instanceof Date
      ? interest.lastSelectedAt.toISOString()
      : interest.lastSelectedAt
    const effective = effectiveCategoryInterestScore({
      category: interest.category,
      score: interest.score,
      lastSelectedAt: selectedAt,
    }, input.now)
    addCappedScore(categoryScores, interest.category, Math.min(1.5, effective / 10), CATEGORY_SCORE_CAP)
  }

  for (const saved of input.savedProducts.slice(0, 40)) {
    const snapshot = parseBuyerAffinitySnapshot(saved.affinitySnapshot)
    if (!snapshot) continue
    const weight = recencyWeight(saved.createdAt, input.now)
    if (weight <= 0) continue

    if (snapshot.shopOwnerId) {
      addCappedScore(shopScores, snapshot.shopOwnerId, SAVED_SHOP_BOOST * weight, SAVED_SHOP_SCORE_CAP)
    }

    if (snapshot.taxonomyId && taxonomyAncestors(snapshot.taxonomyId).length > 0) {
      // Keep a weak root-category signal while preserving stronger leaf/parent niche evidence.
      addCappedScore(categoryScores, snapshot.category, 0.25 * weight, CATEGORY_SCORE_CAP)
      addTaxonomyPathEvidence(taxonomyScores, snapshot.taxonomyId, 1.1 * weight)
    } else {
      // Legacy taxonomy-less listings still contribute to their stable root category.
      addCappedScore(categoryScores, snapshot.category, 0.8 * weight, CATEGORY_SCORE_CAP)
    }

    const taxonomyPath = snapshot.taxonomyId ? taxonomyAncestors(snapshot.taxonomyId) : []
    const productScope = taxonomyPath.length > 0 ? snapshot.taxonomyId : null
    if (productScope && snapshot.priceAmount !== null) {
      const key = priceScopeKey(productScope, snapshot.currency, snapshot.unit)
      const anchors = priceAnchors.get(key) ?? []
      if (anchors.length < 40) anchors.push({ amount: snapshot.priceAmount, weight })
      priceAnchors.set(key, anchors)
    }
    if (snapshot.brand) {
      if (taxonomyPath.length > 0) {
        taxonomyPath.forEach((node, index) => {
          const distanceFromLeaf = taxonomyPath.length - index - 1
          const depthWeight = TAXONOMY_DEPTH_WEIGHTS[distanceFromLeaf]
            ?? TAXONOMY_DEPTH_WEIGHTS[TAXONOMY_DEPTH_WEIGHTS.length - 1]
          addCappedScore(brandScores, scopedKey(node.id, snapshot.brand!), 0.9 * weight * depthWeight, BRAND_SCORE_CAP)
        })
      } else {
        // A broad category is not precise enough to establish model, facet or
        // price preferences. Retain only a weak legacy brand signal.
        addCappedScore(brandScores, scopedKey(snapshot.category, snapshot.brand), 0.1 * weight, BRAND_SCORE_CAP)
      }
    }

    if (productScope && snapshot.model) {
      addCappedScore(modelScores, scopedKey(productScope, snapshot.model), 1.1 * weight, MODEL_SCORE_CAP)
    }

    if (productScope) {
      for (const pair of snapshot.attributes) {
        const key = scopedKey(productScope, pair)
        if (attributeScores.size >= MAX_PROFILE_ATTRIBUTE_VALUES && !attributeScores.has(normalizeAffinityValue(key))) continue
        addCappedScore(attributeScores, key, 0.4 * weight, ATTRIBUTE_SCORE_CAP)
      }
    }
  }

  return {
    categoryScores,
    taxonomyScores,
    shopScores,
    brandScores,
    modelScores,
    attributeScores,
    followedShopIds: new Set(input.followedShopIds.slice(0, 40)),
    confirmedShopIds: new Set((input.confirmedShopIds ?? []).slice(0, 40)),
    priceAnchors,
  }
}

/** Hierarchical taste match, strongest at the same niche and weaker by ancestry. */
export function buyerTaxonomyAffinity(
  profile: BuyerAffinityProfile,
  taxonomyId: string | null | undefined,
  category: string,
): number {
  const path = taxonomyId ? taxonomyAncestors(taxonomyId) : []
  let taxonomy = 0
  path.forEach((node, index) => {
    const distanceFromLeaf = path.length - index - 1
    const pathWeight = CANDIDATE_PATH_WEIGHTS[distanceFromLeaf]
      ?? CANDIDATE_PATH_WEIGHTS[CANDIDATE_PATH_WEIGHTS.length - 1]
    taxonomy += (profile.taxonomyScores.get(node.id) ?? 0) * pathWeight
  })
  return Math.min(3, taxonomy + (profile.categoryScores.get(normalizeAffinityValue(category)) ?? 0))
}

function scorePathScopedValue(
  scores: ReadonlyMap<string, number>,
  taxonomyId: string | null | undefined,
  category: string,
  value: string | null | undefined,
): number {
  if (!value) return 0
  const path = taxonomyId ? taxonomyAncestors(taxonomyId) : []
  if (path.length === 0) return scores.get(scopedKey(category, value)) ?? 0

  // Older taxonomy-less save snapshots carry only the broad category scope.
  // Retain a weak bridge so their brand evidence can still inform a newer leaf.
  const legacyCategorySignal = (scores.get(scopedKey(category, value)) ?? 0) * 0.12
  return path.reduce((sum, node, index) => {
    const distanceFromLeaf = path.length - index - 1
    const pathWeight = CANDIDATE_PATH_WEIGHTS[distanceFromLeaf]
      ?? CANDIDATE_PATH_WEIGHTS[CANDIDATE_PATH_WEIGHTS.length - 1]
    return sum + (scores.get(scopedKey(node.id, value)) ?? 0) * pathWeight
  }, legacyCategorySignal)
}

/**
 * Return a small, explainable adjustment from explicit buyer evidence.
 * Category-specific facets are never compared across unrelated taxonomy leaves.
 */
export function scoreBuyerAffinity(
  candidate: BuyerAffinityCandidate,
  profile: BuyerAffinityProfile,
): BuyerAffinityResult {
  const category = profile.categoryScores.get(normalizeAffinityValue(candidate.category)) ?? 0
  const taxonomy = buyerTaxonomyAffinity(profile, candidate.taxonomyId, candidate.category)
  const brand = scorePathScopedValue(profile.brandScores, candidate.taxonomyId, candidate.category, candidate.brand)
  const taxonomyPath = candidate.taxonomyId ? taxonomyAncestors(candidate.taxonomyId) : []
  const productScope = taxonomyPath.length > 0 ? candidate.taxonomyId : null
  const model = candidate.model && productScope
    ? profile.modelScores.get(scopedKey(productScope, candidate.model)) ?? 0
    : 0

  const attributeMatches = productScope
    ? readScalarAttributePairs(candidate.attributes)
        .map((pair) => profile.attributeScores.get(scopedKey(productScope, pair)) ?? 0)
        .sort((a, b) => b - a)
        .slice(0, 3)
    : []
  const attributes = Math.min(
    TOTAL_ATTRIBUTE_SCORE_CAP,
    attributeMatches.reduce((sum, value) => sum + value, 0),
  )
  const savedShop = profile.shopScores.get(normalizeAffinityValue(candidate.userId)) ?? 0
  const followedShop = profile.followedShopIds.has(candidate.userId) ? FOLLOWED_SHOP_BOOST : 0
  const confirmedPurchaseShop = profile.confirmedShopIds.has(candidate.userId) ? 0.75 : 0
  const candidatePrice = candidate.price
  const candidateCurrency = typeof candidate.currency === 'string' ? candidate.currency.trim().toUpperCase() : 'UGX'
  const candidateUnit = typeof candidate.unit === 'string' && candidate.unit.trim()
    ? normalizeAffinityValue(candidate.unit)
    : null
  const priceAnchors = productScope
    ? profile.priceAnchors.get(priceScopeKey(productScope, candidateCurrency, candidateUnit)) ?? []
    : []
  const totalPriceWeight = priceAnchors.reduce((sum, anchor) => sum + anchor.weight, 0)
  const priceConfidence = Math.min(1, totalPriceWeight)
  const priceSimilarity = typeof candidatePrice === 'number' && Number.isFinite(candidatePrice) && candidatePrice > 0 && totalPriceWeight > 0
    ? priceAnchors.reduce((sum, anchor) =>
        sum + Math.exp(-Math.abs(Math.log(candidatePrice / anchor.amount)) / Math.LN2) * anchor.weight, 0) / totalPriceWeight
    : 0
  const priceAffinity = 0.8 * priceSimilarity * priceConfidence
  const score = Math.min(
    TOTAL_PERSONALISATION_SCORE_CAP,
    category + Math.max(0, taxonomy - category) + brand + model + attributes + savedShop + followedShop + confirmedPurchaseShop + priceAffinity,
  )

  const reasons: string[] = []
  if (category + taxonomy >= 0.25) reasons.push('Matches categories you have explored')
  if (brand + model + attributes >= 0.35) reasons.push('Similar to products you have saved')
  if (savedShop >= 0.2) reasons.push('From a shop where you saved a product')
  if (followedShop > 0) reasons.push('From a shop you follow')
  if (confirmedPurchaseShop > 0) reasons.push('A shop where you previously confirmed a purchase')
  if (priceAffinity >= 0.25) reasons.push('Within the price range of products you have saved')

  return { score, reasons }
}
