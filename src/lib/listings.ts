// Mudaala - listing domain service.
// Search, expiry, refresh rules, saved-search matching.
// All time-dependent logic reads persisted timestamps; nothing is faked in the UI.

import { db } from '@/lib/db'
import { ApiError } from '@/lib/api'
import { LISTING_ACTIVE_DAYS, REFRESH_COOLDOWN_HOURS, EXPIRING_SOON_DAYS } from '@/lib/constants'
import { haversineMeters } from '@/lib/geo'
import { Prisma, type Listing } from '@prisma/client'
import type { ListingQuery } from '@/lib/validation'
import { getSearchTermGroups, searchTextMatchesGroup, scoreListingSearch, parseSearchIntent, diversifySearchResultsBySeller, getSearchableAttributeValues } from '@/lib/search'
import { activeListingEligibilityWhere, activePublicOfferWhere } from '@/lib/listing-visibility'
import { afterRecentListingCursor, encodeRecentListingsCursor, type RecentListingsCursor } from '@/lib/recent-listing-pagination'
import { rankDiscoveryCandidates } from '@/lib/discovery-ranking'
import { buildBuyerAffinityProfile, type BuyerAffinityProfile } from '@/lib/buyer-affinity'
import { buildShopNicheProfiles, type ShopNicheCatalogueRow, type ShopNicheProfile } from '@/lib/shop-niche'
import { isBuyerPersonalisationEnabled, isPulseRankingEnabled } from '@/lib/env-flags'
import { publicListingOwnerWhere, publicShopOwnerWhere } from '@/lib/shop-visibility'
import { selectDailyDropCandidates } from '@/lib/daily-drop-selection'
import { ugandaCalendarDay } from '@/lib/listing-analytics'

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000)
}


// Lazy expiry sweep - idempotent, runs on reads that matter.
// Persisted timestamps decide; expired listings are marked EXPIRED and owners notified.
export async function expireOverdueListings(): Promise<number> {
  const now = new Date()
  const overdue = await db.listing.findMany({
    where: { status: 'ACTIVE', expiresAt: { lt: now } },
    select: { id: true, userId: true, title: true, expiresAt: true },
    take: 500,
  })
  if (overdue.length === 0) return 0
  await db.listing.updateMany({
    where: { id: { in: overdue.map((l) => l.id) } },
    data: { status: 'EXPIRED' },
  })
  await db.notification.createMany({
    data: overdue.map((l) => ({
      userId: l.userId,
      type: 'LISTING_EXPIRED',
      title: 'Listing expired',
      body: `"${l.title}" has expired. Repost it if it is still available.`,
      listingId: l.id,
    })),
  })
  return overdue.length
}

// "Expiring soon" warnings - sent once per listing via expiringNotifiedAt.
export async function notifyExpiringSoon(): Promise<number> {
  const soon = addDays(new Date(), EXPIRING_SOON_DAYS)
  const candidates = await db.listing.findMany({
    where: { status: 'ACTIVE', expiresAt: { lt: soon, gt: new Date() }, expiringNotifiedAt: null },
    select: { id: true, userId: true, title: true, expiresAt: true },
    take: 500,
  })
  if (candidates.length === 0) return 0
  await db.listing.updateMany({
    where: { id: { in: candidates.map((l) => l.id) } },
    data: { expiringNotifiedAt: new Date() },
  })
  await db.notification.createMany({
    data: candidates.map((l) => ({
      userId: l.userId,
      type: 'LISTING_EXPIRING',
      title: 'Listing expiring soon',
      body: `"${l.title}" expires on ${l.expiresAt.toISOString().slice(0, 10)}. Refresh it to stay visible.`,
      listingId: l.id,
    })),
  })
  return candidates.length
}

interface SearchOptions {
  query: ListingQuery
  includeStatuses?: string[]
  /** Supplied only by the public route after optional session authentication. */
  buyerId?: string
}

// The shop identity every buyer should see next to a listing: the named
// business profile (shop name + shop photo), falling back to the account name.
// area/county ride along so the browse feed can disambiguate same-name shops
// ("Nakato · Nakasero" vs "Nakato · Jinja").
export const SHOP_OWNER_INCLUDE = {
  user: {
    select: {
      id: true,
      name: true,
      // profile.lat/lng arrive PRE-ROUNDED to ~100 m (see profile/location
      // route) - enough to order and label distances, never a precise spot.
      profile: { select: { businessName: true, photoUrl: true, coverPhotoUrl: true, category: true, area: true, county: true, lat: true, lng: true } },
    },
  },
} as const

export type ListingWithShop = Prisma.ListingGetPayload<{ include: typeof SHOP_OWNER_INCLUDE }>

// A listing as it leaves the API: the stored JSON photos string becomes a
// real array.
export interface ListingPhotoMetadata { url: string; width: number; height: number; dominantColor: string }
type Serialized<L extends { photos: string; photoMetadata: string }> = Omit<L, 'photos' | 'photoMetadata'> & { photos: string[]; photoMetadata: ListingPhotoMetadata[] }

// Stored photos are a JSON array of URL strings; corrupt data degrades to [].
function parsePhotos(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 500)
      .slice(0, 4)
  } catch {
    return []
  }
}

// Client-supplied photo lists are never trusted: keep only valid URL shapes,
// dedupe, cap at 4. Entries come from our own upload API (/uploads/...) or
// are pasted http(s) links.
export function sanitizePhotos(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const v of input) {
    if (typeof v !== 'string') continue
    const t = v.trim()
    if (t.length === 0 || t.length > 500) continue
    const allowed = t.startsWith('/uploads/') || /^https?:\/\/\S+$/i.test(t)
    if (allowed && !out.includes(t)) out.push(t)
    if (out.length >= 4) break
  }
  return out
}

export function sanitizePhotoMetadata(input: unknown, photoUrls: readonly string[]): ListingPhotoMetadata[] {
  if (!Array.isArray(input)) return []
  const allowedUrls = new Set(photoUrls)
  const output: ListingPhotoMetadata[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const value = item as Record<string, unknown>
    const url = typeof value.url === 'string' ? value.url.trim() : ''
    const width = value.width
    const height = value.height
    const dominantColor = value.dominantColor
    if (!allowedUrls.has(url) ||
      !Number.isInteger(width) || (width as number) < 1 || (width as number) > 20_000 ||
      !Number.isInteger(height) || (height as number) < 1 || (height as number) > 20_000 ||
      typeof dominantColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(dominantColor)) continue
    if (output.some((entry) => entry.url === url)) continue
    output.push({ url, width: width as number, height: height as number, dominantColor: dominantColor.toLowerCase() })
    if (output.length >= 4) break
  }
  return output
}

function parsePhotoMetadata(raw: string | null | undefined, photoUrls: readonly string[]): ListingPhotoMetadata[] {
  if (!raw) return []
  try { return sanitizePhotoMetadata(JSON.parse(raw), photoUrls) } catch { return [] }
}

// Serialize a listing for the API: URLs and safe layout metadata become arrays.
export function serializeListing<T extends { photos: string; photoMetadata: string }>(listing: T): Serialized<T> {
  const { photos, photoMetadata, ...rest } = listing
  const urls = parsePhotos(photos)
  return { ...rest, photos: urls, photoMetadata: parsePhotoMetadata(photoMetadata, urls) }
}

function searchWhereGroups(query: string, includeLocation = true): Prisma.ListingWhereInput[] {
  return getSearchTermGroups(query).map((group) => {
    const alternatives: Prisma.ListingWhereInput[] = []
    for (const term of group.terms) {
      alternatives.push(
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { brand: { contains: term, mode: 'insensitive' } },
        { model: { contains: term, mode: 'insensitive' } },
        { category: { contains: term, mode: 'insensitive' } },
      )
      if (includeLocation) {
        alternatives.push(
          { area: { contains: term, mode: 'insensitive' } },
          { county: { contains: term, mode: 'insensitive' } },
        )
      }
    }
    for (const category of group.categories) {
      alternatives.push({ category: { equals: category, mode: 'insensitive' } })
    }
    return { OR: alternatives }
  })
}

/**
 * A small public daily selection. Candidate selection uses only fresh, public,
 * active offers and rotates within each seller. It never uses clicks, price,
 * buyer identity or stock claims as a promotion signal.
 */
export async function getDailyDropListings(now: Date = new Date()): Promise<{
  dayKey: string
  items: Serialized<ListingWithShop>[]
}> {
  const dayKey = ugandaCalendarDay(now)
  const freshSince = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000)
  const eligibleWhere: Prisma.ListingWhereInput = {
    AND: [
      activePublicOfferWhere(now),
      {
        country: 'UG',
        isSeed: false,
        publishedAt: { gte: freshSince, lte: now },
      },
      { user: { is: { isSeed: false } } },
    ],
  }

  // Read a bounded light candidate window. Full seller/listing data is fetched
  // only for the selected IDs, not for every candidate in the window.
  const candidates = await db.listing.findMany({
    where: eligibleWhere,
    orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
    take: 300,
    select: { id: true, userId: true, category: true, publishedAt: true },
  })
  const ids = selectDailyDropCandidates(candidates, {
    dayKey,
    now,
    freshnessDays: 14,
    minimumShops: 3,
    limit: 6,
  }).map((item) => item.id)

  if (ids.length === 0) return { dayKey, items: [] }

  const fullRows = await db.listing.findMany({
    where: { AND: [eligibleWhere, { id: { in: ids } }] },
    include: SHOP_OWNER_INCLUDE,
  })
  const rowsById = new Map(fullRows.map((row) => [row.id, row]))
  const items = ids.flatMap((id) => {
    const row = rowsById.get(id)
    return row ? [serializeListing(row)] : []
  })

  // Re-check the minimum after the second read: a listing can be hidden,
  // expired or a seller suspended between candidate selection and hydration.
  // Never render a partial shelf that no longer meets the independent-shop rule.
  if (new Set(items.map((item) => item.userId)).size < 3) {
    return { dayKey, items: [] }
  }

  return { dayKey, items }
}

/**
 * CPU-bounded, chronological public offer stream for the Browse shelf and
 * Recently Added page. When a district is selected, its offers are exhausted
 * first; the same cursor then continues through the rest of Uganda.
 */
export async function getRecentlyAddedListings(options: {
  county?: string
  limit: number
  cursor?: RecentListingsCursor | null
}): Promise<{ items: Serialized<ListingWithShop>[]; nextCursor: string | null }> {
  const now = new Date()
  const county = options.county?.trim() || undefined
  const limit = Math.max(1, Math.min(24, Math.trunc(options.limit)))
  const current = options.cursor ?? null
  const recentSince = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const baseWhere: Prisma.ListingWhereInput = {
    ...activePublicOfferWhere(now),
    country: 'UG',
    publishedAt: { gte: recentSince },
  }
  const orderBy: Prisma.ListingOrderByWithRelationInput[] = [
    { publishedAt: 'desc' },
    { id: 'desc' },
  ]
  const items: ListingWithShop[] = []
  let localPosition = current?.local ?? null
  let nationwidePosition = current?.nationwide ?? null
  let localDone = !county || current?.localDone === true

  if (county && !localDone) {
    const localWhere: Prisma.ListingWhereInput = {
      AND: [
        baseWhere,
        { county },
        ...(localPosition ? [afterRecentListingCursor(localPosition)] : []),
      ],
    }
    const localRows = await db.listing.findMany({
      where: localWhere,
      orderBy,
      take: limit + 1,
      include: SHOP_OWNER_INCLUDE,
    })
    const localHasMore = localRows.length > limit
    const selectedLocal = localRows.slice(0, limit)
    items.push(...selectedLocal)
    if (selectedLocal.length > 0) {
      const last = selectedLocal[selectedLocal.length - 1]
      localPosition = { publishedAt: last.publishedAt.toISOString(), id: last.id }
    }
    if (localHasMore) {
      return {
        items: items.map(serializeListing),
        nextCursor: encodeRecentListingsCursor({
          local: localPosition,
          nationwide: nationwidePosition,
          localDone: false,
        }),
      }
    }
    // The district stream is exhausted; subsequent results can come from the
    // rest of Uganda without repeating the district's listings.
    localDone = true
  }

  const remaining = limit - items.length
  const nationwideWhere: Prisma.ListingWhereInput = {
    AND: [
      baseWhere,
      ...(county ? [{ county: { not: county } }] : []),
      ...(nationwidePosition ? [afterRecentListingCursor(nationwidePosition)] : []),
    ],
  }
  // When local items exactly fill the page, probe one national row to decide
  // whether a next page exists without advancing the national cursor early.
  const nationalTake = remaining > 0 ? remaining + 1 : 1
  const nationwideRows = await db.listing.findMany({
    where: nationwideWhere,
    orderBy,
    take: nationalTake,
    include: SHOP_OWNER_INCLUDE,
  })
  const nationalHasMore = remaining === 0
    ? nationwideRows.length > 0
    : nationwideRows.length > remaining
  const selectedNationwide = remaining > 0 ? nationwideRows.slice(0, remaining) : []
  items.push(...selectedNationwide)
  if (selectedNationwide.length > 0) {
    const last = selectedNationwide[selectedNationwide.length - 1]
    nationwidePosition = { publishedAt: last.publishedAt.toISOString(), id: last.id }
  }

  return {
    items: items.map(serializeListing),
    nextCursor: nationalHasMore
      ? encodeRecentListingsCursor({
          local: localPosition,
          nationwide: nationwidePosition,
          localDone: true,
        })
      : null,
  }
}

/**
 * Build a bounded request-local profile from existing buyer-controlled records.
 * No raw search history, impression history, IP/device identifier or new
 * persistent profile is created. Every query is scoped to the authenticated
 * user and capped before it reaches the ranker.
 */
async function loadBuyerAffinityProfile(userId: string, now: Date): Promise<BuyerAffinityProfile> {
  const savedSince = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
  const [categoryInterests, savedProducts, followedShops, confirmedSales] = await Promise.all([
    db.categoryInterest.findMany({
      where: { userId },
      orderBy: [{ score: 'desc' }, { lastSelectedAt: 'desc' }],
      take: 32,
      select: { category: true, score: true, lastSelectedAt: true },
    }),
    db.savedProduct.findMany({
      where: { userId, createdAt: { gte: savedSince } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        createdAt: true,
        affinitySnapshot: true,
      },
    }),
    db.shopFollow.findMany({
      where: { followerId: userId, shopOwner: { is: publicShopOwnerWhere } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: { shopOwnerId: true },
    }),
    // A completed purchase contributes relationship evidence only when this
    // authenticated buyer explicitly confirmed it through their own enquiry.
    db.sale.findMany({
      where: {
        status: 'COMPLETED',
        buyerConfirmedAt: { gte: savedSince },
        confirmations: { some: { outcome: 'CONFIRMED' } },
        enquiry: { is: { shopperId: userId } },
      },
      orderBy: { buyerConfirmedAt: 'desc' },
      take: 40,
      select: { userId: true },
    }),
  ])

  return buildBuyerAffinityProfile({
    categoryInterests,
    savedProducts,
    followedShopIds: followedShops.map((follow) => follow.shopOwnerId),
    confirmedShopIds: confirmedSales.map((sale) => sale.userId),
    now,
  })
}

/**
 * Derive each candidate shop's separate product niches from its active public
 * offers. Aggregate by taxonomy leaf rather than collapsing a merchant into
 * BusinessProfile.category. The result is bounded and request-local.
 */
async function loadShopNicheProfiles(
  userIds: readonly string[],
  declaredCategories: ReadonlyMap<string, string | null>,
  now: Date,
): Promise<Map<string, ShopNicheProfile>> {
  const boundedUserIds = [...new Set(userIds)].slice(0, 300)
  if (boundedUserIds.length === 0) return new Map()

  // Windowed SQL guarantees a fair per-shop niche budget: the busiest twelve
  // active offer categories per candidate shop, not the first 2,400 rows from
  // whichever seller happens to sort first. This query mirrors the public
  // listing-owner/status/expiry predicates and returns only aggregate counts.
  const rows = await db.$queryRaw<ShopNicheCatalogueRow[]>(Prisma.sql`
    SELECT niche."userId", niche."taxonomyId", niche.category, niche."listingCount", niche."totalOfferCount"
    FROM (
      SELECT
        listing."userId",
        listing."taxonomyId",
        listing.category,
        COUNT(*)::int AS "listingCount",
        SUM(COUNT(*)) OVER (PARTITION BY listing."userId")::int AS "totalOfferCount",
        ROW_NUMBER() OVER (
          PARTITION BY listing."userId"
          ORDER BY COUNT(*) DESC, listing."taxonomyId" ASC NULLS LAST, listing.category ASC
        ) AS niche_rank
      FROM public."Listing" AS listing
      INNER JOIN public."User" AS account
        ON account.id = listing."userId"
      LEFT JOIN public."BusinessProfile" AS profile
        ON profile."userId" = listing."userId"
      WHERE listing."userId" IN (${Prisma.join(boundedUserIds)})
        AND listing.status = 'ACTIVE'
        AND listing.type = 'OFFER'
        AND listing."expiresAt" > ${now}
        AND account."suspendedAt" IS NULL
        AND (profile."userId" IS NULL OR profile."moderationStatus" = 'ACTIVE')
      GROUP BY listing."userId", listing."taxonomyId", listing.category
    ) AS niche
    WHERE niche.niche_rank <= 12
    ORDER BY niche."userId" ASC, niche.niche_rank ASC
  `)

  return buildShopNicheProfiles(rows, declaredCategories)
}

export async function searchListings({ query, includeStatuses = ['ACTIVE'], buyerId }: SearchOptions): Promise<{
  items: Serialized<ListingWithShop>[]
  total: number
  page: number
  pageSize: number
  pageCount: number
}> {
  const page = query.page ?? 1
  const pageSize = query.pageSize ?? 20
  const intent = parseSearchIntent(query.q ?? '')
  const searchText = intent.text
  const minPrice = query.minPrice === undefined ? intent.minPrice
    : intent.minPrice === undefined ? query.minPrice : Math.max(query.minPrice, intent.minPrice)
  const maxPrice = query.maxPrice === undefined ? intent.maxPrice
    : intent.maxPrice === undefined ? query.maxPrice : Math.min(query.maxPrice, intent.maxPrice)
  // Unqualified Browse uses fair discovery; text search keeps relevance ranking.
  const effectiveSort = intent.sort && query.sort === undefined
    ? intent.sort
    : (searchText && query.sort === 'discovery' ? 'newest' : query.sort) ?? (searchText ? 'newest' : 'discovery')

  const where: Prisma.ListingWhereInput = {
    ...(includeStatuses.length === 1 && includeStatuses[0] === 'ACTIVE'
      ? activeListingEligibilityWhere()
      : { status: { in: includeStatuses } }),
    user: { is: publicListingOwnerWhere },
  }
  // Use the same persisted-status + live-expiry predicate as Growth Coach and
  // market-price snapshots, so a delayed sweep cannot surface stale offers.

  if (searchText) {
    // Every meaningful word must match, but each word may use customer-language
    // synonyms or an inferred category. Price phrases are extracted first, so
    // "perfume under 50k" filters by price instead of searching for "50k".
    where.AND = searchWhereGroups(query.q ?? '')
  }
  if (query.type) where.type = query.type
  if (query.category) where.category = query.category
  if (query.county) where.county = query.county
  if (query.unit) where.unit = query.unit
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {
      ...(minPrice !== undefined ? { gte: minPrice } : {}),
      ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
    }
  }

  const orderBy: Prisma.ListingOrderByWithRelationInput =
    effectiveSort === 'price_asc' ? { price: { sort: 'asc', nulls: 'last' } } : effectiveSort === 'price_desc' ? { price: { sort: 'desc', nulls: 'last' } } : { refreshedAt: 'desc' }

  // Keep a copy of the non-text filters for a bounded Unicode-normalized
  // fallback. PostgreSQL's raw contains filter cannot find mathematical
  // alphanumeric letters (for example 𝐩𝐞𝐫𝐟𝐮𝐦𝐞), even though the shared
  // normalizer correctly converts them to ordinary ASCII.
  const textFallbackWhere: Prisma.ListingWhereInput = { ...where }
  delete textFallbackWhere.AND

  // Plain Browse and filter pages use true database pagination: only fetch the
  // requested page plus the total count. Do not scan hundreds of listings just
  // to rank an ordinary feed page; that adds database work and can stall Worker
  // requests as the catalogue grows.
  if (effectiveSort === 'discovery' && !searchText) {
    const pageStart = (page - 1) * pageSize
    // Personalisation is a second opt-in inside Pulse. Explicit category
    // selection remains authoritative; only unfiltered discovery is adapted.
    const pulseRankingEnabled = isPulseRankingEnabled()
    const DISCOVERY_CANDIDATE_WINDOW = 300
    const now = new Date()
    const buyerAffinityRequested = Boolean(
      buyerId && !query.category && pulseRankingEnabled && isBuyerPersonalisationEnabled(),
    )
    const buyerProfilePromise: Promise<BuyerAffinityProfile | undefined> = buyerAffinityRequested
      ? loadBuyerAffinityProfile(buyerId!, now).catch(() => {
          // Personalisation is optional. A failed profile read must never break Browse.
          console.warn('[discovery] buyer affinity unavailable; using standard ranking')
          return undefined
        })
      : Promise.resolve(undefined)
    const [candidates, total, buyerProfile] = await Promise.all([
      db.listing.findMany({
        where,
        orderBy: [{ refreshedAt: 'desc' }, { id: 'desc' }],
        skip: pulseRankingEnabled ? undefined : pageStart,
        take: pulseRankingEnabled ? DISCOVERY_CANDIDATE_WINDOW : pageSize,
        select: {
          id: true, userId: true, title: true, description: true, category: true, type: true,
          ...(pulseRankingEnabled ? {
            taxonomyId: true,
            attributes: true,
            price: true,
            currency: true,
            unit: true,
            availabilityStatus: true,
          } : {}),
          ...(buyerAffinityRequested ? { brand: true, model: true } : {}),
          county: true, area: true, publishedAt: true, refreshedAt: true, viewCount: true,
          user: { select: { createdAt: true, profile: { select: { createdAt: true, category: true } } } },
        },
      }),
      db.listing.count({ where }),
      buyerProfilePromise,
    ])
    const declaredShopCategories = new Map<string, string | null>(
      candidates.map((candidate) => [candidate.userId, candidate.user.profile?.category ?? null]),
    )
    const shopNicheProfiles: Map<string, ShopNicheProfile> | undefined = buyerProfile
      ? await loadShopNicheProfiles(
          candidates.map((candidate) => candidate.userId),
          declaredShopCategories,
          now,
        ).catch(() => {
          // Niche enrichment is optional; catalogue or aggregate-query failure must not break Browse.
          console.warn('[discovery] shop niche profiles unavailable; using buyer and marketplace signals')
          return undefined
        })
      : undefined
    const kampalaToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now)
    const since = new Date(`${kampalaToday}T00:00:00+03:00`)
    since.setUTCDate(since.getUTCDate() - 6)
    const sinceDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(since)

    const analytics = candidates.length
      ? await db.listingDailyAnalytics.groupBy({
          by: ['listingId'],
          where: { listingId: { in: candidates.map((item) => item.id) }, day: { gte: sinceDay } },
          _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
        })
      : []
    const exposureRows = pulseRankingEnabled && candidates.length
      ? await db.listingExposureDaily.groupBy({
          by: ['listingId'],
          where: { listingId: { in: candidates.map((item) => item.id) }, day: { gte: sinceDay } },
          _sum: { impressions: true },
        })
      : []
    const outcomeSince = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
    // Outcome evidence is an experimental Pulse signal, not a background
    // analytics dependency. Avoid querying buyer-linked commerce tables while
    // Pulse is disabled, and do not aggregate buyer REQUEST listings.
    const offerCandidateIds = pulseRankingEnabled
      ? candidates.filter((item) => item.type === 'OFFER').map((item) => item.id)
      : []
    const [authenticatedEnquiryRows, confirmedSaleRows] = await Promise.all([
      offerCandidateIds.length
        ? db.enquiry.groupBy({
            by: ['listingId'],
            where: {
              listingId: { in: offerCandidateIds },
              shopperId: { not: null },
              status: { in: ['OPEN', 'RESOLVED'] },
              createdAt: { gte: outcomeSince },
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      offerCandidateIds.length
        ? db.sale.findMany({
            where: {
              status: 'COMPLETED',
              buyerConfirmedAt: { gte: outcomeSince },
              confirmations: { some: { outcome: 'CONFIRMED' } },
              enquiry: { is: { listingId: { in: offerCandidateIds }, shopperId: { not: null } } },
            },
            orderBy: { buyerConfirmedAt: 'desc' },
            take: 1200,
            select: { enquiry: { select: { listingId: true } } },
          })
        : Promise.resolve([]),
    ])
    const enquiriesByListing = new Map<string, number>()
    for (const row of authenticatedEnquiryRows) {
      enquiriesByListing.set(row.listingId, Number(row._count._all))
    }
    const confirmedSalesByListing = new Map<string, number>()
    for (const sale of confirmedSaleRows) {
      const listingId = sale.enquiry?.listingId
      if (listingId) confirmedSalesByListing.set(listingId, (confirmedSalesByListing.get(listingId) ?? 0) + 1)
    }
    const exposureByListing = new Map<string, number>()
    for (const row of exposureRows) {
      if (row.listingId) exposureByListing.set(row.listingId, row._sum.impressions ?? 0)
    }
    const engagementByListing = new Map<string, { views: number; calls: number; whatsapp: number; shares: number }>()
    for (const event of analytics) {
      if (!event.listingId) continue
      engagementByListing.set(event.listingId, {
        views: event._sum.views ?? 0,
        calls: event._sum.callClicks ?? 0,
        whatsapp: event._sum.whatsappClicks ?? 0,
        shares: event._sum.shareClicks ?? 0,
      })
    }
    const ranked = rankDiscoveryCandidates(candidates.map((candidate) => {
      const engagement = engagementByListing.get(candidate.id)
      const affinityFields = candidate as typeof candidate & {
        taxonomyId?: string | null
        brand?: string | null
        model?: string | null
        attributes?: Prisma.JsonValue | null
        price?: number | null
        currency?: string | null
        unit?: string | null
        availabilityStatus?: string | null
      }
      return {
        id: candidate.id,
        userId: candidate.userId,
        title: candidate.title,
        description: candidate.description,
        category: candidate.category,
        type: candidate.type,
        taxonomyId: affinityFields.taxonomyId,
        brand: affinityFields.brand,
        model: affinityFields.model,
        attributes: affinityFields.attributes,
        price: affinityFields.price,
        currency: affinityFields.currency,
        unit: affinityFields.unit,
        availabilityStatus: affinityFields.availabilityStatus,
        authenticatedEnquiries90d: enquiriesByListing.get(candidate.id) ?? 0,
        buyerConfirmedSales90d: confirmedSalesByListing.get(candidate.id) ?? 0,
        county: candidate.county,
        area: candidate.area,
        publishedAt: candidate.publishedAt,
        refreshedAt: candidate.refreshedAt,
        viewCount: candidate.viewCount,
        views7d: engagement?.views,
        exposureCount7d: pulseRankingEnabled ? exposureByListing.get(candidate.id) ?? 0 : undefined,
        isNewShop: pulseRankingEnabled
          ? (candidate.user.profile?.createdAt ?? candidate.user.createdAt).getTime() >= now.getTime() - 14 * 24 * 60 * 60 * 1000
          : undefined,
        callClicks7d: engagement?.calls ?? 0,
        whatsappClicks7d: engagement?.whatsapp ?? 0,
        shareClicks7d: engagement?.shares ?? 0,
      }
    }), {
      now,
      category: query.category,
      area: pulseRankingEnabled ? query.rankArea : undefined,
      county: pulseRankingEnabled ? query.rankCounty : undefined,
      limit: pulseRankingEnabled ? DISCOVERY_CANDIDATE_WINDOW : pageSize,
      rotationBucket: Number(kampalaToday.replaceAll('-', '')),
      buyerProfile,
      shopNicheProfiles,
      operationalSignalsEnabled: pulseRankingEnabled,
    })
    const visibleIds = (pulseRankingEnabled ? ranked.slice(pageStart, pageStart + pageSize) : ranked)
      .map((entry) => entry.candidate.id)
    const fullRows = visibleIds.length
      ? await db.listing.findMany({ where: { AND: [where, { id: { in: visibleIds } }] }, include: SHOP_OWNER_INCLUDE })
      : []
    const rowsById = new Map(fullRows.map((row) => [row.id, row]))
    return {
      items: visibleIds.flatMap((id) => {
        const row = rowsById.get(id)
        return row ? [serializeListing(row)] : []
      }),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  if ((effectiveSort === 'newest' || effectiveSort === undefined) && !searchText) {
    const pageStart = (page - 1) * pageSize
    const [pageRows, total] = await Promise.all([
      db.listing.findMany({
        where,
        orderBy: [orderBy],
        skip: pageStart,
        take: pageSize,
        include: SHOP_OWNER_INCLUDE,
      }),
      db.listing.count({ where }),
    ])
    return {
      items: pageRows.map(serializeListing),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  // Text search uses a bounded ranking window to preserve relevance and
  // Unicode-normalized fallback. Candidate scans select only ranking fields;
  // full listing and seller details are fetched for the returned page.
  if (effectiveSort === 'newest' || effectiveSort === undefined) {
    const PHOTO_BOOST_SCAN_CAP = 500
    const BAND_MS = 24 * 60 * 60 * 1000
    const now = Date.now()
    const pageStart = (page - 1) * pageSize

    // Ranking needs only these compact fields for the candidate window.
    // Fetch full listing + seller details only for the page we will return.
    // This avoids joining/serializing hundreds of complete listings on every
    // Browse request while preserving the existing ranking and Unicode fallback.
    const rankingSelect = {
      id: true,
      userId: true,
      photos: true,
      refreshedAt: true,
      title: true,
      description: true,
      category: true,
      area: true,
      county: true,
      brand: true,
      model: true,
      attributes: true,
    } as const
    const [all, total, fallbackCandidates] = await Promise.all([
      db.listing.findMany({
        where,
        orderBy: [orderBy],
        take: PHOTO_BOOST_SCAN_CAP,
        select: rankingSelect,
      }),
      db.listing.count({ where }),
      searchText
        ? db.listing.findMany({
            where: textFallbackWhere,
            orderBy: [orderBy],
            take: PHOTO_BOOST_SCAN_CAP,
            select: rankingSelect,
          })
        : Promise.resolve([] as Array<Pick<Listing, 'id' | 'userId' | 'photos' | 'refreshedAt' | 'title' | 'description' | 'category' | 'area' | 'county' | 'brand' | 'model' | 'attributes'>>),
    ])

    // Match normalized seller text in a capped recent window, then merge it
    // with database matches. Never scan the whole listings table. Count the
    // overlap in SQL so total remains correct even when the fallback finds
    // rows that also matched the ordinary database filter.
    const groups = searchText ? getSearchTermGroups(query.q ?? '') : []
    const normalizedFallback = fallbackCandidates.filter((row) =>
      groups.length > 0 && groups.every((group) => searchTextMatchesGroup(
        group,
        [row.title, row.description, row.category, row.area, row.county, row.brand, row.model, ...getSearchableAttributeValues(row.attributes)],
        row.category,
      )),
    )
    const allIds = new Set(all.map((row) => row.id))
    const extraFallback = normalizedFallback.filter((row) => !allIds.has(row.id))
    const overlapCount = extraFallback.length
      ? await db.listing.count({ where: { AND: [where, { id: { in: extraFallback.map((row) => row.id) } }] } })
      : 0
    const combined = [...all, ...extraFallback]
    const adjustedTotal = total + extraFallback.length - overlapCount

    const ranked = combined.map((row, index) => ({
      row,
      index,
      band: Math.floor((now - row.refreshedAt.getTime()) / BAND_MS),
      hasPhoto: parsePhotos(row.photos).length > 0,
      relevance: searchText ? scoreListingSearch({
        title: row.title,
        description: row.description,
        category: row.category,
        area: row.area,
        county: row.county,
        brand: row.brand,
        model: row.model,
        attributes: row.attributes,
      }, searchText) : 0,
    }))
    ranked.sort((a, b) =>
      (query.q ? b.relevance - a.relevance : 0) ||
      a.band - b.band ||
      (a.hasPhoto === b.hasPhoto ? a.index - b.index : a.hasPhoto ? -1 : 1),
    )
    // Keep relevance ranking as the primary order, but prevent one shop's
    // catalogue from occupying the first results when other relevant shops
    // have matching listings. Pagination happens after diversification.
    const diversified = diversifySearchResultsBySeller(ranked, (entry) => entry.row.userId)
    let pageIds = diversified.slice(pageStart, pageStart + pageSize).map((entry) => entry.row.id)

    // Only the current page needs the seller join and full fields used by cards.
    // Restore the ranker's exact order after the indexed ID lookup.
    const fullRows = pageIds.length
      ? await db.listing.findMany({
          // Reapply current visibility and structured filters, but not the
          // raw database text predicate: Unicode fallback matches are valid
          // candidates even when PostgreSQL ILIKE could not match their glyphs.
          where: { AND: [textFallbackWhere, { id: { in: pageIds } }] },
          include: SHOP_OWNER_INCLUDE,
        })
      : []
    const fullRowsById = new Map(fullRows.map((row) => [row.id, row]))

    return {
      items: pageIds.flatMap((id) => {
        const row = fullRowsById.get(id)
        return row ? [serializeListing(row)] : []
      }),
      total: adjustedTotal,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(adjustedTotal / pageSize)),
    }
  }

  // "Near me": order by real walking-sense distance to the buyer. SQLite has
  // no geo index, so we scan the matching rows (capped), compute haversine
  // from the buyer's position to each SHOP's blurred spot, and paginate in
  // memory. Sorting on the server (not per browser page) keeps page 2 honest:
  // the nearest shop is always on page 1. Shops without a spot fall in
  // after the located ones, in freshness order.
  if (query.sort === 'nearest' && query.lat !== undefined && query.lng !== undefined) {
    const NEAREST_SCAN_CAP = 500
    const [all, total, fallbackCandidates] = await Promise.all([
      db.listing.findMany({ where, orderBy: [orderBy], take: NEAREST_SCAN_CAP, include: SHOP_OWNER_INCLUDE }),
      db.listing.count({ where }),
      searchText
        ? db.listing.findMany({ where: textFallbackWhere, orderBy: [orderBy], take: NEAREST_SCAN_CAP, include: SHOP_OWNER_INCLUDE })
        : Promise.resolve([] as ListingWithShop[]),
    ])
    const groups = searchText ? getSearchTermGroups(query.q ?? '') : []
    const normalizedFallback = fallbackCandidates.filter((row) =>
      groups.length > 0 && groups.every((group) => searchTextMatchesGroup(
        group, [row.title, row.description, row.category, row.area, row.county, row.brand, row.model, ...getSearchableAttributeValues(row.attributes)], row.category,
      )),
    )
    const allIds = new Set(all.map((row) => row.id))
    const extraFallback = normalizedFallback.filter((row) => !allIds.has(row.id))
    const overlapCount = extraFallback.length
      ? await db.listing.count({ where: { AND: [where, { id: { in: extraFallback.map((row) => row.id) } }] } })
      : 0
    const combined = [...all, ...extraFallback]
    const adjustedTotal = total + extraFallback.length - overlapCount
    const buyer = { lat: query.lat, lng: query.lng }
    const ranked = combined.map((row, index) => {
      const spot = row.user.profile
      const meters = spot && spot.lat !== null && spot.lng !== null ? haversineMeters(buyer, { lat: spot.lat, lng: spot.lng }) : null
      return { row, meters, index }
    })
    ranked.sort((a, b) => {
      if (a.meters === null && b.meters === null) return a.index - b.index
      if (a.meters === null) return 1
      if (b.meters === null) return -1
      return a.meters - b.meters || a.index - b.index
    })
    const pageRows = ranked.slice((page - 1) * pageSize, page * pageSize).map((entry) => entry.row)
    return {
      items: pageRows.map(serializeListing),
      total: adjustedTotal,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(adjustedTotal / pageSize)),
    }
  }

  // Price-intent sorting uses a bounded in-memory merge too, so Unicode-styled
  // seller text is not lost just because the query asked for the cheapest or
  // most expensive matching products.
  if (searchText && (effectiveSort === 'price_asc' || effectiveSort === 'price_desc')) {
    const SEARCH_SCAN_CAP = 500
    const [all, total, fallbackCandidates] = await Promise.all([
      db.listing.findMany({ where, orderBy: [orderBy], take: SEARCH_SCAN_CAP, include: SHOP_OWNER_INCLUDE }),
      db.listing.count({ where }),
      db.listing.findMany({ where: textFallbackWhere, orderBy: [orderBy], take: SEARCH_SCAN_CAP, include: SHOP_OWNER_INCLUDE }),
    ])
    const groups = getSearchTermGroups(query.q ?? '')
    const normalizedFallback = fallbackCandidates.filter((row) =>
      groups.length > 0 && groups.every((group) => searchTextMatchesGroup(
        group, [row.title, row.description, row.category, row.area, row.county, row.brand, row.model, ...getSearchableAttributeValues(row.attributes)], row.category,
      )),
    )
    const allIds = new Set(all.map((row) => row.id))
    const extraFallback = normalizedFallback.filter((row) => !allIds.has(row.id))
    const overlapCount = extraFallback.length
      ? await db.listing.count({ where: { AND: [where, { id: { in: extraFallback.map((row) => row.id) } }] } })
      : 0
    const combined = [...all, ...extraFallback]
    const adjustedTotal = total + extraFallback.length - overlapCount
    combined.sort((a, b) => {
      const aPrice = a.price
      const bPrice = b.price
      if (aPrice === null && bPrice !== null) return 1
      if (bPrice === null && aPrice !== null) return -1
      if (aPrice !== null && bPrice !== null && aPrice !== bPrice) {
        return effectiveSort === 'price_asc' ? aPrice - bPrice : bPrice - aPrice
      }
      return b.refreshedAt.getTime() - a.refreshedAt.getTime()
    })
    const pageRows = combined.slice((page - 1) * pageSize, page * pageSize)
    return {
      items: pageRows.map(serializeListing),
      total: adjustedTotal,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(adjustedTotal / pageSize)),
    }
  }

  const [rows, total] = await Promise.all([
    db.listing.findMany({
      where,
      orderBy: [orderBy],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: SHOP_OWNER_INCLUDE,
    }),
    db.listing.count({ where }),
  ])

  const items = rows.map(serializeListing)
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) }
}

// Check a listing against a saved-search query (shared matching rules).
function listingMatchesQuery(listing: Listing, query: ListingQuery): boolean {
  if (query.type && listing.type !== query.type) return false
  if (query.category && listing.category !== query.category) return false
  if (query.county && listing.county !== query.county) return false
  if (query.unit && listing.unit !== query.unit) return false
  const intent = parseSearchIntent(query.q ?? '')
  if (intent.text) {
    const values = [listing.title, listing.description, listing.category, listing.area, listing.county, listing.brand, listing.model, ...getSearchableAttributeValues(listing.attributes)]
    if (!getSearchTermGroups(query.q ?? '').every((group) => searchTextMatchesGroup(group, values, listing.category))) return false
  }
  const minPrice = query.minPrice === undefined ? intent.minPrice
    : intent.minPrice === undefined ? query.minPrice : Math.max(query.minPrice, intent.minPrice)
  const maxPrice = query.maxPrice === undefined ? intent.maxPrice
    : intent.maxPrice === undefined ? query.maxPrice : Math.min(query.maxPrice, intent.maxPrice)
  if (minPrice !== undefined && (listing.price === null || listing.price < minPrice)) return false
  if (maxPrice !== undefined && (listing.price === null || listing.price > maxPrice)) return false
  return true
}

// After a new listing is published, update every OTHER user's saved searches
// that match it and send real NEW_MATCH notifications with real counts.
export async function notifySavedSearchMatches(listing: Listing): Promise<void> {
  const searches = await db.savedSearch.findMany({
    where: { userId: { not: listing.userId } },
    include: { user: { select: { id: true } } },
  })
  for (const search of searches) {
    let parsed: ListingQuery
    try {
      parsed = JSON.parse(search.queryJson) as ListingQuery
    } catch {
      console.error(`[saved-search] corrupt queryJson for ${search.id}`)
      continue
    }
    if (!listingMatchesQuery(listing, parsed)) continue

    // Recompute the honest total of currently matching ACTIVE listings.
    const total = await db.listing.count({ where: { ...whereFromQuery(parsed), ...activeListingEligibilityWhere() } })
    await db.$transaction(async (tx) => {
      await tx.savedSearch.update({ where: { id: search.id }, data: { lastMatchCount: total, lastCheckedAt: new Date() } })
      await tx.notification.create({
        data: {
          userId: search.userId,
          type: 'NEW_MATCH',
          title: `New match for "${search.name}"`,
          body: `"${listing.title}" (${listing.county}) matches your saved search.`,
          listingId: listing.id,
        },
      })
    })
  }
}

function whereFromQuery(query: ListingQuery): Prisma.ListingWhereInput {
  const where: Prisma.ListingWhereInput = {}
  if (query.type) where.type = query.type
  if (query.category) where.category = query.category
  if (query.county) where.county = query.county
  if (query.unit) where.unit = query.unit
  const intent = parseSearchIntent(query.q ?? '')
  if (intent.text) where.AND = searchWhereGroups(query.q ?? '')
  const minPrice = query.minPrice === undefined ? intent.minPrice
    : intent.minPrice === undefined ? query.minPrice : Math.max(query.minPrice, intent.minPrice)
  const maxPrice = query.maxPrice === undefined ? intent.maxPrice
    : intent.maxPrice === undefined ? query.maxPrice : Math.min(query.maxPrice, intent.maxPrice)
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {
      ...(minPrice !== undefined ? { gte: minPrice } : {}),
      ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
    }
  }
  return where
}

// Refresh: bump refreshedAt, extend expiry. ACTIVE only, 24h cooldown.
export async function refreshListing(listing: Listing): Promise<Listing> {
  if (listing.status !== 'ACTIVE') {
    throw new ApiError(409, 'Only active listings can be refreshed. Repost it instead.')
  }
  const cooldownMs = REFRESH_COOLDOWN_HOURS * 60 * 60 * 1000
  const cooldownEnds = new Date(listing.refreshedAt.getTime() + cooldownMs)
  if (cooldownEnds.getTime() > Date.now()) {
    throw new ApiError(429, `You can refresh this listing again after ${cooldownEnds.toLocaleString('en-KE')}`)
  }

  const now = new Date()
  const changed = await db.listing.updateMany({
    where: {
      id: listing.id,
      userId: listing.userId,
      status: 'ACTIVE',
      refreshedAt: { lte: new Date(now.getTime() - cooldownMs) },
    },
    data: { refreshedAt: now, expiresAt: addDays(now, LISTING_ACTIVE_DAYS), expiringNotifiedAt: null },
  })
  if (changed.count === 0) {
    const current = await getOwnedListingOr404(listing.id, listing.userId)
    if (current.status !== 'ACTIVE') {
      throw new ApiError(409, 'Only active listings can be refreshed. Repost it instead.')
    }
    const currentCooldownEnds = new Date(current.refreshedAt.getTime() + cooldownMs)
    if (currentCooldownEnds.getTime() > Date.now()) {
      throw new ApiError(429, `You can refresh this listing again after ${currentCooldownEnds.toLocaleString('en-KE')}`)
    }
    throw new ApiError(409, 'This listing changed while refreshing. Please try again.')
  }

  const updated = await db.listing.findFirst({ where: { id: listing.id, userId: listing.userId } })
  if (!updated) throw new ApiError(404, 'Listing not found')
  return updated
}

// Ownership is enforced here - callers pass the authenticated user's id.
export async function getOwnedListingOr404(id: string, userId: string): Promise<Listing> {
  // Keep the tenant predicate in the database query itself; callers never
  // materialize another owner's private listing before returning a 404.
  const listing = await db.listing.findFirst({ where: { id, userId } })
  if (!listing) throw new ApiError(404, 'Listing not found')
  return listing
}


/**
 * Reuse Browse's exact language/category matching for server-side demand
 * counts. Location matching can be excluded when counting shops that actually
 * offer a product rather than merely being located in a searched area.
 */
export function getListingSearchWhereGroups(query: string, includeLocation = true): Prisma.ListingWhereInput[] {
  return searchWhereGroups(query, includeLocation)
}
