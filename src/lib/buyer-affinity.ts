import type { Prisma } from '@prisma/client'
import { effectiveCategoryInterestScore } from './category-interest'

export interface BuyerCategoryInterestInput {
  category: string
  score: number
  lastSelectedAt: Date | string
}

export interface BuyerAffinitySnapshotSource {
  category: string
  brand: string | null
  model: string | null
  attributes: unknown
}

export interface BuyerAffinitySnapshot {
  version: 1
  category: string
  brand: string | null
  model: string | null
  attributes: string[]
}

export interface BuyerSavedProductInput {
  createdAt: Date
  affinitySnapshot: unknown
}

export interface BuyerAffinityProfileInput {
  categoryInterests: readonly BuyerCategoryInterestInput[]
  savedProducts: readonly BuyerSavedProductInput[]
  followedShopIds: readonly string[]
  now: Date
}

export interface BuyerAffinityCandidate {
  userId: string
  category: string
  brand?: string | null
  model?: string | null
  attributes?: unknown
}

export interface BuyerAffinityProfile {
  readonly categoryScores: ReadonlyMap<string, number>
  readonly brandScores: ReadonlyMap<string, number>
  readonly modelScores: ReadonlyMap<string, number>
  readonly attributeScores: ReadonlyMap<string, number>
  readonly followedShopIds: ReadonlySet<string>
}

export interface BuyerAffinityResult {
  score: number
  reasons: string[]
}

const SAVED_SIGNAL_HALF_LIFE_DAYS = 45
const CATEGORY_SCORE_CAP = 2.5
const BRAND_SCORE_CAP = 2
const MODEL_SCORE_CAP = 2.2
const ATTRIBUTE_SCORE_CAP = 1.2
const TOTAL_ATTRIBUTE_SCORE_CAP = 1.8
const TOTAL_PERSONALISATION_SCORE_CAP = 8.5
const MAX_PROFILE_ATTRIBUTE_VALUES = 128
const MAX_SNAPSHOT_ATTRIBUTE_VALUES = 32
const FOLLOWED_SHOP_BOOST = 0.9

export function normalizeAffinityValue(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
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
      return key && value ? [`${key}:${value}`] : []
    })
}

/**
 * Capture the public product features that gave rise to a buyer's save.
 * Normalised scalar attributes keep the snapshot small and prevent later
 * merchant edits from silently rewriting the buyer's original evidence.
 */
export function createBuyerAffinitySnapshot(
  source: BuyerAffinitySnapshotSource,
): Prisma.InputJsonObject {
  return {
    version: 1,
    category: normalizeAffinityValue(source.category.slice(0, 120)),
    brand: source.brand ? normalizeAffinityValue(source.brand.slice(0, 120)) || null : null,
    model: source.model ? normalizeAffinityValue(source.model.slice(0, 120)) || null : null,
    attributes: readScalarAttributePairs(source.attributes),
  }
}

function parseBuyerAffinitySnapshot(value: unknown): BuyerAffinitySnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const snapshot = value as Record<string, unknown>
  if (
    snapshot.version !== 1
    || typeof snapshot.category !== 'string'
    || (snapshot.brand !== null && typeof snapshot.brand !== 'string')
    || (snapshot.model !== null && typeof snapshot.model !== 'string')
    || !Array.isArray(snapshot.attributes)
  ) return null

  return {
    version: 1,
    category: normalizeAffinityValue(snapshot.category.slice(0, 120)),
    brand: typeof snapshot.brand === 'string' ? normalizeAffinityValue(snapshot.brand.slice(0, 120)) : null,
    model: typeof snapshot.model === 'string' ? normalizeAffinityValue(snapshot.model.slice(0, 120)) : null,
    attributes: snapshot.attributes
      .slice(0, MAX_SNAPSHOT_ATTRIBUTE_VALUES)
      .filter((pair): pair is string => typeof pair === 'string' && pair.length <= 240 && pair.includes(':')),
  }
}

function recencyWeight(createdAt: Date, now: Date): number {
  const timestamp = createdAt.getTime()
  if (!Number.isFinite(timestamp)) return 0
  const ageDays = Math.max(0, (now.getTime() - timestamp) / 86_400_000)
  if (ageDays > SAVED_SIGNAL_HALF_LIFE_DAYS * 2) return 0
  return Math.pow(0.5, ageDays / SAVED_SIGNAL_HALF_LIFE_DAYS)
}

/**
 * Build a bounded, sparse buyer-affinity representation from explicit,
 * buyer-controlled evidence. Legacy saves without a versioned snapshot are
 * intentionally ignored rather than inferred from a listing that may have
 * changed since the buyer saved it.
 */
export function buildBuyerAffinityProfile(input: BuyerAffinityProfileInput): BuyerAffinityProfile {
  const categoryScores = new Map<string, number>()
  const brandScores = new Map<string, number>()
  const modelScores = new Map<string, number>()
  const attributeScores = new Map<string, number>()

  for (const interest of input.categoryInterests.slice(0, 32)) {
    const selectedAt = interest.lastSelectedAt instanceof Date
      ? interest.lastSelectedAt.toISOString()
      : interest.lastSelectedAt
    const effective = effectiveCategoryInterestScore({
      category: interest.category,
      score: interest.score,
      lastSelectedAt: selectedAt,
    }, input.now)
    // Explicit category selection is useful evidence, but is intentionally
    // weaker than a saved product with concrete product attributes.
    addCappedScore(categoryScores, interest.category, Math.min(1.5, effective / 10), CATEGORY_SCORE_CAP)
  }

  for (const saved of input.savedProducts.slice(0, 40)) {
    const snapshot = parseBuyerAffinitySnapshot(saved.affinitySnapshot)
    if (!snapshot) continue
    const weight = recencyWeight(saved.createdAt, input.now)
    if (weight <= 0) continue

    addCappedScore(categoryScores, snapshot.category, 0.8 * weight, CATEGORY_SCORE_CAP)
    addCappedScore(brandScores, snapshot.brand, 0.9 * weight, BRAND_SCORE_CAP)
    addCappedScore(modelScores, snapshot.model, 1.1 * weight, MODEL_SCORE_CAP)

    for (const pair of snapshot.attributes) {
      if (attributeScores.size >= MAX_PROFILE_ATTRIBUTE_VALUES && !attributeScores.has(normalizeAffinityValue(pair))) continue
      addCappedScore(attributeScores, pair, 0.4 * weight, ATTRIBUTE_SCORE_CAP)
    }
  }

  return {
    categoryScores,
    brandScores,
    modelScores,
    attributeScores,
    followedShopIds: new Set(input.followedShopIds.slice(0, 40)),
  }
}

/**
 * Return a small, explainable adjustment. Personalisation is additive and
 * bounded; it cannot make an ineligible listing eligible. The caller and
 * ranker restrict it to Browse without explicit text/category intent.
 * Exposure balance and seller interleaving remain active, but live exposure
 * fairness must be measured before this experimental signal is enabled.
 */
export function scoreBuyerAffinity(
  candidate: BuyerAffinityCandidate,
  profile: BuyerAffinityProfile,
): BuyerAffinityResult {
  const category = profile.categoryScores.get(normalizeAffinityValue(candidate.category)) ?? 0
  const brand = candidate.brand
    ? profile.brandScores.get(normalizeAffinityValue(candidate.brand)) ?? 0
    : 0
  const model = candidate.model
    ? profile.modelScores.get(normalizeAffinityValue(candidate.model)) ?? 0
    : 0

  const attributeMatches = readScalarAttributePairs(candidate.attributes)
    .map((pair) => profile.attributeScores.get(pair) ?? 0)
    .sort((a, b) => b - a)
    .slice(0, 3)
  const attributes = Math.min(
    TOTAL_ATTRIBUTE_SCORE_CAP,
    attributeMatches.reduce((sum, value) => sum + value, 0),
  )
  const followedShop = profile.followedShopIds.has(candidate.userId) ? FOLLOWED_SHOP_BOOST : 0
  const score = Math.min(
    TOTAL_PERSONALISATION_SCORE_CAP,
    category + brand + model + attributes + followedShop,
  )

  const reasons: string[] = []
  if (category >= 0.25) reasons.push('Matches categories you have explored')
  if (brand + model + attributes >= 0.35) reasons.push('Similar to products you have saved')
  if (followedShop > 0) reasons.push('From a shop you follow')

  return { score, reasons }
}
