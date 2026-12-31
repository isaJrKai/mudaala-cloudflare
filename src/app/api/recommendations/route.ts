import { NextRequest } from 'next/server'
import { CATEGORY_KEYS } from '@/lib/constants'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { ApiError, jsonOk, route } from '@/lib/api'
import { getSessionUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { haversineMeters } from '@/lib/geo'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { SHOP_OWNER_INCLUDE, serializeListing } from '@/lib/listings'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { rankBuyerRecommendations, type BuyerRecommendationProfile, type RecommendationSeed } from '@/lib/buyer-recommendations'
import {
  composeHomeMerchandising,
  HOME_MERCHANDISING_POLICY_VERSION,
  HOME_EXPLORATION_POLICY_VERSION,
  isHomeHeroEligible,
  scoreHomeMerchandising,
  type HomeMerchandisingCandidate,
} from '@/lib/home-merchandising'

export const dynamic = 'force-dynamic'

const CANDIDATE_LIMIT = 300
const MAX_RESULT_LIMIT = 18
const PROFILE_LOOKBACK_DAYS = 180

function finiteCoordinate(raw: string | null, minimum: number, maximum: number): number | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value >= minimum && value <= maximum ? value : NaN
}

function parseListingIds(raw: string | null): string[] {
  if (!raw) return []
  return [...new Set(raw.split(',').map((value) => value.trim()).filter((value) => /^[a-zA-Z0-9_-]{8,32}$/.test(value)))].slice(0, 30)
}

function hasListingPhoto(raw: string): boolean {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) && value.some((photo) => typeof photo === 'string' && photo.trim().length > 0)
  } catch {
    return false
  }
}

function structuredAttributes(value: unknown): Readonly<Record<string, unknown>> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null
}

function parseSavedSearch(raw: string): { category?: string; query?: string } {
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const record = value as Record<string, unknown>
    return {
      ...(typeof record.category === 'string' && record.category !== 'any' ? { category: record.category } : {}),
      ...(typeof record.q === 'string' && record.q.trim() ? { query: record.q.trim().slice(0, 120) } : {}),
    }
  } catch {
    return {}
  }
}

function seedFromListing(row: {
  category: string
  title: string
  description: string
  brand: string | null
  model: string | null
}): RecommendationSeed {
  return {
    category: row.category,
    title: row.title,
    description: row.description,
    brand: row.brand,
    model: row.model,
  }
}

/**
 * A privacy-preserving "For you" shelf.
 *
 * It uses only account-owned, intentional signals and buyer-confirmed commerce
 * outcomes. Anonymous buyers receive a useful fresh/fair discovery ranking.
 * Browser coordinates are optional, used for this request only, and never stored.
 */
export async function GET(request: NextRequest) {
  return route(async () => {
    const verdict = await hit(`buyer-recommendations:ip:${getClientIp(request)}`, 60, 60_000)
    if (!verdict.ok) throw new ApiError(429, 'You are browsing recommendations too quickly. Please try again shortly.')
    const params = request.nextUrl.searchParams
    const lat = finiteCoordinate(params.get('lat'), -90, 90)
    const lng = finiteCoordinate(params.get('lng'), -180, 180)
    if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng)) || (lat === null) !== (lng === null)) {
      throw new ApiError(400, 'Send both valid location coordinates or leave location off')
    }

    const requestedLimit = Number(params.get('limit') ?? 12)
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(MAX_RESULT_LIMIT, Math.trunc(requestedLimit)))
      : 12
    const personalization = params.get('personalize') !== '0'
    const requestedCategory = params.get('category')?.trim() || null
    const preferredCategory = requestedCategory && CATEGORY_KEYS.includes(requestedCategory as typeof CATEGORY_KEYS[number]) ? requestedCategory : null
    const excludedIds = parseListingIds(params.get('exclude'))
    const preferredHeroId = parseListingIds(params.get('hero'))[0] ?? null
    const explorationEnabled = params.get('explore') === '1'
    const explorationVariant = explorationEnabled ? 'explore' : 'control'
    const viewer = await getSessionUser()
    const now = new Date()

    let profile: BuyerRecommendationProfile = {}
    let savedListingIds: string[] = []
    if (viewer && personalization) {
      const cutoff = new Date(now.getTime() - PROFILE_LOOKBACK_DAYS * 86_400_000)
      const [interests, savedProducts, followedShops, savedSearches, enquiries] = await Promise.all([
        db.categoryInterest.findMany({
          where: { userId: viewer.id },
          select: { category: true, score: true, lastSelectedAt: true },
        }),
        db.savedProduct.findMany({
          where: { userId: viewer.id },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: { listingId: true },
        }),
        db.shopFollow.findMany({
          where: { followerId: viewer.id },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: { shopOwnerId: true },
        }),
        db.savedSearch.findMany({
          where: { userId: viewer.id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { queryJson: true },
        }),
        db.enquiry.findMany({
          where: { shopperId: viewer.id, createdAt: { gte: cutoff } },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            listingId: true,
            sales: {
              where: { status: 'COMPLETED', buyerConfirmedAt: { not: null } },
              select: { id: true },
            },
          },
        }),
      ])

      savedListingIds = savedProducts.map((item) => item.listingId)
      const enquiryListingIds = enquiries.map((item) => item.listingId)
      const seedIds = [...new Set([...savedListingIds, ...enquiryListingIds])].slice(0, 80)
      const seedRows = seedIds.length > 0
        ? await db.listing.findMany({
            where: { id: { in: seedIds }, isSeed: false },
            select: { id: true, category: true, title: true, description: true, brand: true, model: true },
          })
        : []
      const seedById = new Map(seedRows.map((row) => [row.id, seedFromListing(row)]))
      const recentEnquiries = enquiries
        .filter((item) => item.sales.length === 0)
        .flatMap((item) => {
          const seed = seedById.get(item.listingId)
          return seed ? [seed] : []
        })
      const confirmedPurchases = enquiries
        .filter((item) => item.sales.length > 0)
        .flatMap((item) => {
          const seed = seedById.get(item.listingId)
          return seed ? [seed] : []
        })

      profile = {
        categoryInterests: interests,
        savedProducts: savedListingIds.flatMap((id) => {
          const seed = seedById.get(id)
          return seed ? [seed] : []
        }),
        savedSearches: savedSearches.map((item) => parseSavedSearch(item.queryJson)),
        followedShopIds: followedShops.map((item) => item.shopOwnerId),
        recentEnquiries,
        confirmedPurchases,
        preferredCategory,
      }
    } else {
      profile = { preferredCategory }
    }

    const excludedOwner = viewer ? { userId: { not: viewer.id } } : {}
    const candidateRows = await db.listing.findMany({
      where: {
        AND: [
          activePublicOfferWhere(now),
          { isSeed: false, country: 'UG' },
          ...(excludedIds.length ? [{ id: { notIn: excludedIds } }] : []),
          excludedOwner,
        ],
      },
      orderBy: [{ refreshedAt: 'desc' }, { id: 'desc' }],
      take: CANDIDATE_LIMIT,
      select: {
        id: true,
        userId: true,
        title: true,
        description: true,
        category: true,
        taxonomyId: true,
        brand: true,
        model: true,
        attributes: true,
        photos: true,
        price: true,
        currency: true,
        unit: true,
        availabilityStatus: true,
        availabilityUpdatedAt: true,
        area: true,
        county: true,
        publishedAt: true,
        refreshedAt: true,
        user: {
          select: {
            createdAt: true,
            profile: { select: { createdAt: true, lat: true, lng: true } },
          },
        },
      },
    })

    if (candidateRows.length === 0) {
      return jsonOk({
        hero: null, items: [], reasons: {}, personalized: false, hasPersonalSignals: false,
        policyVersion: HOME_MERCHANDISING_POLICY_VERSION,
        exploration: { enabled: explorationEnabled, variant: explorationVariant, listingId: null, slot: null, policyVersion: HOME_EXPLORATION_POLICY_VERSION },
      })
    }

    const ids = candidateRows.map((row) => row.id)
    const sellerIds = [...new Set(candidateRows.map((row) => row.userId))]
    const sinceDay = ugandaCalendarDayOffset(6, now)
    const [exposureRows, spotlightExposureRows, confirmedSaleRows] = await Promise.all([
      db.listingExposureDaily.groupBy({
        by: ['listingId'],
        where: { listingId: { in: ids }, day: { gte: sinceDay } },
        _sum: { impressions: true },
      }),
      // Compare only the fifth Spotlight card in each experiment arm.
      // Its zero-based position is 4 and is safely clamped to the final bucket (3).
      // Excluding the ordinary 'hero' surface avoids mixing fourth-card data.
      db.listingExposureDaily.groupBy({
        by: ['listingId'],
        where: {
          listingId: { in: ids }, day: { gte: sinceDay }, posBucket: 3,
          surface: { in: ['spotlight-control', 'spotlight-explore'] },
        },
        _sum: { impressions: true, opens: true },
      }),
      db.sale.groupBy({
        by: ['userId'],
        where: {
          userId: { in: sellerIds },
          status: 'COMPLETED',
          buyerConfirmedAt: { not: null },
          soldAt: { gte: new Date(now.getTime() - 90 * 86_400_000) },
        },
        _count: { _all: true },
      }),
    ])

    const exposureByListing = new Map(exposureRows.flatMap((row) =>
      row.listingId ? [[row.listingId, row._sum.impressions ?? 0] as const] : [],
    ))
    const spotlightExposureByListing = new Map(spotlightExposureRows.flatMap((row) =>
      row.listingId ? [[row.listingId, {
        impressions: row._sum.impressions ?? 0,
        opens: row._sum.opens ?? 0,
      }] as const] : [],
    ))
    const exposureBySeller = new Map<string, number>()
    for (const row of candidateRows) {
      exposureBySeller.set(row.userId, (exposureBySeller.get(row.userId) ?? 0) + (exposureByListing.get(row.id) ?? 0))
    }
    const confirmedSalesBySeller = new Map(confirmedSaleRows.map((row) => [row.userId, row._count._all]))

    // Exposure coverage is limited to this bounded 300-listing pool. It is an
    // opportunity signal, never a total-reach measure or a merchant trust score.
    const eligibleCandidates = candidateRows.filter((row) => !savedListingIds.includes(row.id))
    const hasPersonalSignals = Boolean(
      profile.categoryInterests?.some((item) => item.score > 0) ||
      profile.savedProducts?.length ||
      profile.savedSearches?.some((item) => item.category || item.query) ||
      profile.followedShopIds?.length ||
      profile.recentEnquiries?.length ||
      profile.confirmedPurchases?.length ||
      profile.preferredCategory,
    )
    const ranked = rankBuyerRecommendations(eligibleCandidates.map((row) => {
      const shopSpot = row.user.profile
      const distanceMeters = lat !== null && lng !== null && shopSpot?.lat !== null && shopSpot?.lat !== undefined && shopSpot?.lng !== null && shopSpot?.lng !== undefined
        ? haversineMeters({ lat, lng }, { lat: shopSpot.lat, lng: shopSpot.lng })
        : null
      const sellerCreatedAt = shopSpot?.createdAt ?? row.user.createdAt
      return {
        id: row.id,
        userId: row.userId,
        title: row.title,
        description: row.description,
        category: row.category,
        brand: row.brand,
        model: row.model,
        area: row.area,
        county: row.county,
        publishedAt: row.publishedAt,
        refreshedAt: row.refreshedAt,
        distanceMeters,
        sellerImpressions7d: exposureBySeller.get(row.userId) ?? 0,
        sellerAgeDays: Math.max(0, (now.getTime() - sellerCreatedAt.getTime()) / 86_400_000),
        buyerConfirmedSales90d: confirmedSalesBySeller.get(row.userId) ?? 0,
      }
    }), profile, {
      now,
      // Keep a small reserve so hero and product slate can be composed together.
      limit: Math.min(24, limit + 1),
      personalization,
      rotationBucket: Number(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(now).replaceAll('-', '')),
    })

    const rankingById = new Map(ranked.map((item) => [item.candidate.id, item]))
    const homeCandidates = eligibleCandidates.flatMap((row) => {
      const relevance = rankingById.get(row.id)
      if (!relevance) return []
      const shopSpot = row.user.profile
      const sellerCreatedAt = shopSpot?.createdAt ?? row.user.createdAt
      const homeCandidate: HomeMerchandisingCandidate = {
        id: row.id,
        userId: row.userId,
        title: row.title,
        description: row.description,
        category: row.category,
        taxonomyId: row.taxonomyId,
        brand: row.brand,
        model: row.model,
        attributes: structuredAttributes(row.attributes),
        hasPhoto: hasListingPhoto(row.photos),
        price: row.price,
        currency: row.currency,
        unit: row.unit,
        availabilityStatus: row.availabilityStatus,
        availabilityUpdatedAt: row.availabilityUpdatedAt,
        refreshedAt: row.refreshedAt,
        publishedAt: row.publishedAt,
        sellerAgeDays: Math.max(0, (now.getTime() - sellerCreatedAt.getTime()) / 86_400_000),
        sellerImpressions7d: exposureBySeller.get(row.userId) ?? 0,
        spotlightImpressions7d: spotlightExposureByListing.get(row.id)?.impressions ?? 0,
        spotlightOpens7d: spotlightExposureByListing.get(row.id)?.opens ?? 0,
        buyerConfirmedSales90d: confirmedSalesBySeller.get(row.userId) ?? 0,
        buyerIntentScore: relevance.scoreBreakdown.buyerIntent,
        relationshipScore: relevance.scoreBreakdown.relationships,
        // No verified service-area schema exists yet; proximity is not delivery evidence.
        fulfilmentSuitability: null,
      }
      return [{
        candidate: { id: row.id, userId: row.userId, hasPhoto: homeCandidate.hasPhoto },
        baseScore: relevance.score,
        ...scoreHomeMerchandising(homeCandidate, { now, personalization: personalization && hasPersonalSignals }),
      }]
    })

    const composition = composeHomeMerchandising(homeCandidates, { limit, preferredHeroId, excludedIds, explorationEnabled })
    const requestedIds = [
      ...(composition.hero ? [composition.hero.candidate.id] : []),
      ...composition.items.map((item) => item.candidate.id),
    ]
    const uniqueRequestedIds = [...new Set(requestedIds)]
    const rows = uniqueRequestedIds.length > 0
      ? await db.listing.findMany({
          where: { AND: [activePublicOfferWhere(now), { id: { in: uniqueRequestedIds } }] },
          include: SHOP_OWNER_INCLUDE,
        })
      : []
    const byId = new Map(rows.map((row) => [row.id, row]))
    const heroRow = composition.hero ? byId.get(composition.hero.candidate.id) : undefined
    const serializedHero = heroRow ? serializeListing(heroRow) : null
    const hero = serializedHero && isHomeHeroEligible({
      title: serializedHero.title,
      category: serializedHero.category,
      description: serializedHero.description,
      hasPhoto: serializedHero.photos.length > 0,
      price: serializedHero.price,
      currency: serializedHero.currency,
      availabilityStatus: serializedHero.availabilityStatus,
      availabilityUpdatedAt: serializedHero.availabilityUpdatedAt,
    }, now) ? serializedHero : null
    const items = composition.items.flatMap((item) => {
      const row = byId.get(item.candidate.id)
      return row ? [serializeListing(row)] : []
    })
    const explorationListingId = composition.exploration
      && items.some((item) => item.id === composition.exploration!.candidate.id)
      ? composition.exploration.candidate.id
      : null
    const reasons = Object.fromEntries([
      ...(hero ? [[hero.id, rankingById.get(hero.id)?.reasons[0] ?? 'Clear product details from an active shop'] as const] : []),
      ...items.map((item) => [item.id, explorationListingId === item.id
        ? 'A less-seen product selected for controlled discovery'
        : rankingById.get(item.id)?.reasons[0] ?? 'A fresh option from Mudaala'] as const),
    ])

    return jsonOk({
      hero,
      items,
      reasons,
      personalized: Boolean(personalization && hasPersonalSignals),
      hasPersonalSignals,
      policyVersion: HOME_MERCHANDISING_POLICY_VERSION,
      exploration: {
        enabled: explorationEnabled,
        variant: explorationVariant,
        listingId: explorationListingId,
        slot: explorationListingId ? 5 : null,
        policyVersion: HOME_EXPLORATION_POLICY_VERSION,
      },
    })
  })
}
