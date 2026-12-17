import { buyerTaxonomyAffinity, type BuyerAffinityProfile } from './buyer-affinity'
import { taxonomyAncestors } from './product-taxonomy'

export interface ShopNicheCatalogueRow {
  userId: string
  taxonomyId: string | null
  category: string
  listingCount: number
  totalOfferCount?: number
}

export interface ShopNicheProfile {
  userId: string
  activeOfferCount: number
  leafTaxonomyCounts: ReadonlyMap<string, number>
  categoryCounts: ReadonlyMap<string, number>
  declaredCategory: string | null
}

export interface ShopNicheCandidate {
  userId: string
  category: string
  taxonomyId?: string | null
}

export interface ShopNicheScore {
  score: number
  evidence: 'catalogue' | 'declared-category' | 'unknown'
}

const MIN_CATALOGUE_FOR_NICHE_PROFILE = 3
const FULL_CATALOGUE_CONFIDENCE_AT = 6
const SHOP_NICHE_SCORE_CAP = 1.5

/**
 * Build a multi-niche signature per shop from its current public offers.
 * A shop can have several independent leaf niches; it is not forced into one
 * profile category. Only counts are retained in this request-local object.
 */
export function buildShopNicheProfiles(
  rows: readonly ShopNicheCatalogueRow[],
  declaredCategories: ReadonlyMap<string, string | null | undefined> = new Map(),
): Map<string, ShopNicheProfile> {
  const profiles = new Map<string, {
    activeOfferCount: number
    leafTaxonomyCounts: Map<string, number>
    categoryCounts: Map<string, number>
  }>()

  for (const row of rows) {
    if (!row.userId || !Number.isFinite(row.listingCount) || row.listingCount <= 0) continue
    const current = profiles.get(row.userId) ?? {
      activeOfferCount: 0,
      leafTaxonomyCounts: new Map<string, number>(),
      categoryCounts: new Map<string, number>(),
    }
    current.activeOfferCount = row.totalOfferCount !== undefined && Number.isFinite(row.totalOfferCount)
      ? Math.max(current.activeOfferCount, row.totalOfferCount)
      : current.activeOfferCount + row.listingCount
    const category = row.category.trim().toLowerCase()
    if (category) {
      current.categoryCounts.set(category, (current.categoryCounts.get(category) ?? 0) + row.listingCount)
    }
    if (row.taxonomyId) {
      current.leafTaxonomyCounts.set(
        row.taxonomyId,
        (current.leafTaxonomyCounts.get(row.taxonomyId) ?? 0) + row.listingCount,
      )
    }
    profiles.set(row.userId, current)
  }

  // Keep shops with no catalogue aggregate too: the self-declared category is
  // a weak fallback signal, never equivalent to observed product assortment.
  for (const userId of declaredCategories.keys()) {
    if (!profiles.has(userId)) {
      profiles.set(userId, {
        activeOfferCount: 0,
        leafTaxonomyCounts: new Map(),
        categoryCounts: new Map(),
      })
    }
  }

  return new Map([...profiles.entries()].map(([userId, profile]) => [
    userId,
    {
      userId,
      activeOfferCount: profile.activeOfferCount,
      leafTaxonomyCounts: profile.leafTaxonomyCounts,
      categoryCounts: profile.categoryCounts,
      declaredCategory: declaredCategories.get(userId) ?? null,
    },
  ]))
}

/**
 * Match the buyer's interest to the candidate's niche and then ask how much
 * of this particular shop's visible catalogue serves that niche.
 *
 * This prevents a general shop's unrelated products from inheriting the same
 * boost as its relevant category subset. Small catalogues remain "unknown"
 * until at least three active offers provide enough evidence to describe them.
 */
export function scoreShopNicheAffinity(
  candidate: ShopNicheCandidate,
  buyerProfile: BuyerAffinityProfile,
  shopProfiles: ReadonlyMap<string, ShopNicheProfile>,
): ShopNicheScore {
  const shop = shopProfiles.get(candidate.userId)
  if (!shop) return { score: 0, evidence: 'unknown' }

  const buyerFit = buyerTaxonomyAffinity(buyerProfile, candidate.taxonomyId, candidate.category)
  if (buyerFit <= 0) return { score: 0, evidence: 'unknown' }

  if (shop.activeOfferCount < MIN_CATALOGUE_FOR_NICHE_PROFILE) {
    const declaredMatches = shop.declaredCategory?.trim().toLowerCase() === candidate.category.trim().toLowerCase()
    const categoryEvidence = buyerProfile.categoryScores.get(candidate.category.trim().toLowerCase()) ?? 0
    if (!declaredMatches || categoryEvidence <= 0) return { score: 0, evidence: 'unknown' }
    return {
      score: Math.min(0.2, categoryEvidence * 0.08),
      evidence: 'declared-category',
    }
  }

  const candidateCount = candidate.taxonomyId
    ? shop.leafTaxonomyCounts.get(candidate.taxonomyId) ?? 0
    : shop.categoryCounts.get(candidate.category.trim().toLowerCase()) ?? 0
  if (candidateCount <= 0) return { score: 0, evidence: 'unknown' }

  const nicheShare = candidateCount / Math.max(1, shop.activeOfferCount)
  const catalogueConfidence = Math.min(1, shop.activeOfferCount / FULL_CATALOGUE_CONFIDENCE_AT)
  // Diminishing returns: a niche representing 25% of a shop's catalogue is
  // meaningful, but a broad multi-category shop is not penalised to zero.
  const specialization = Math.sqrt(Math.min(1, nicheShare))
  const score = Math.min(
    SHOP_NICHE_SCORE_CAP,
    buyerFit * specialization * catalogueConfidence * 0.5,
  )

  return {
    score,
    evidence: score > 0 ? 'catalogue' : 'unknown',
  }
}

/** Useful for tests and diagnostics without exposing buyer or seller IDs. */
export function shopNichePath(taxonomyId: string | null | undefined): string[] {
  return taxonomyId ? taxonomyAncestors(taxonomyId).map((node) => node.id) : []
}
