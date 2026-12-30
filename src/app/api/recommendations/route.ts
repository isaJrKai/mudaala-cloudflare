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

export const dynamic = 'force-dynamic'

const CANDIDATE_LIMIT = 300
const MAX_RESULT_LIMIT = 18
const PROFILE_LOOKBACK_DAYS = 180

function finiteCoordinate(raw: string | null, minimum: number, maximum: number): number | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value >= minimum && value <= maximum ? value : NaN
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
        brand: true,
        model: true,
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
      return jsonOk({ items: [], reasons: {}, personalized: Boolean(viewer && personalization), hasPersonalSignals: false })
    }

    const ids = candidateRows.map((row) => row.id)
    const sellerIds = [...new Set(candidateRows.map((row) => row.userId))]
    const sinceDay = ugandaCalendarDayOffset(6, now)
    const [exposureRows, confirmedSaleRows] = await Promise.all([
      db.listingExposureDaily.groupBy({
        by: ['listingId'],
        where: { listingId: { in: ids }, day: { gte: sinceDay } },
        _sum: { impressions: true },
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
    const exposureBySeller = new Map<string, number>()
    for (const row of candidateRows) {
      exposureBySeller.set(row.userId, (exposureBySeller.get(row.userId) ?? 0) + (exposureByListing.get(row.id) ?? 0))
    }
    const confirmedSalesBySeller = new Map(confirmedSaleRows.map((row) => [row.userId, row._count._all]))

    const eligibleCandidates = candidateRows.filter((row) => !savedListingIds.includes(row.id))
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
      limit,
      personalization,
      rotationBucket: Number(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(now).replaceAll('-', '')),
    })

    const rankedIds = ranked.map((item) => item.candidate.id)
    const rows = rankedIds.length > 0
      ? await db.listing.findMany({
          where: { AND: [activePublicOfferWhere(now), { id: { in: rankedIds } }] },
          include: SHOP_OWNER_INCLUDE,
        })
      : []
    const byId = new Map(rows.map((row) => [row.id, row]))
    const items = rankedIds.flatMap((id) => {
      const row = byId.get(id)
      return row ? [serializeListing(row)] : []
    })
    const reasons = Object.fromEntries(ranked.map((item) => [item.candidate.id, item.reasons[0] ?? 'A fresh option from Mudaala']))

    const hasPersonalSignals = Boolean(
      profile.categoryInterests?.some((item) => item.score > 0) ||
      profile.savedProducts?.length ||
      profile.savedSearches?.some((item) => item.category || item.query) ||
      profile.followedShopIds?.length ||
      profile.recentEnquiries?.length ||
      profile.confirmedPurchases?.length ||
      profile.preferredCategory,
    )

    return jsonOk({
      items,
      reasons,
      personalized: Boolean(personalization && hasPersonalSignals),
      hasPersonalSignals,
    })
  })
}
