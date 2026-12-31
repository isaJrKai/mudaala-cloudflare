// Mudaala - shop domain service.
// The shop is the seller's own space: identity (name/photo/location/hours)
// plus their public catalogue (ACTIVE listings). Trust is earned honestly:
// we never claim platform vetting - the checklist reflects what the seller
// actually filled in, and the badge says exactly that.

import { db } from '@/lib/db'
import { mediaPublishingEnabled, mediaTestingModeEnabled, isMediaTestAdmin } from '@/lib/merchant-media'
import { getSessionUser } from '@/lib/auth'
import { SHOP_OWNER_INCLUDE, serializeListing } from '@/lib/listings'
import { activeListingExpiryFilter } from '@/lib/listing-visibility'
import type { ListingWithShop } from '@/lib/listings'
import { normalizeShopCode } from '@/lib/format'
import { categoryLabel } from '@/lib/constants'
import { findTaxonomyNode } from '@/lib/product-taxonomy'
import { normalizeShopSearchQuery, shopProductMatchesQuery, shopSearchAttributes } from '@/lib/shop-search-terms'
import { isAdminUser } from '@/lib/admin'
import { publicShopOwnerWhere } from '@/lib/shop-visibility'

import {
  shopChecklistFor, shopChecklistComplete, shopProfileChecklistFor, shopProfileChecklistComplete,
  type ShopChecklist, type ShopPublicChecklist,
} from '@/lib/shop-checklist'
export { shopChecklistFor, shopChecklistComplete }
export type { ShopChecklist }

export interface ShopShowroomItem {
  id: string
  title: string
  description: string
  category: string
  price: number | null
  currency: string
  availability: string
  photoUrl: string | null
  createdAt: string
}

interface ShopPageData {
  media: { id: string; kind: string; canonicalUrl: string | null; caption: string | null; durationSeconds: number | null; visibility: string; createdAt: string }[]
  showroomItems: ShopShowroomItem[]
  standaloneShowrooms: { slug: string; title: string; headline: string | null; coverPhotoUrl: string | null }[]
  shop: {
    id: string
    name: string
    isAdmin: boolean
    photoUrl: string | null
    coverPhotoUrl: string | null
    websiteUrl: string | null
    category: string | null
    description: string | null
    hours: string | null
    area: string | null
    county: string | null
    country: string
    phone: string
    whatsapp: string | null
    // True only after an actual phone-ownership challenge succeeds.
    // Matching a self-entered contact number to a login number is NOT proof.
    phoneConfirmed: boolean
    // Public identity code ("MD-4821") - stable for the life of the shop.
    shopCode: string | null
    // Self-reported mobile-money merchant identity. The pay sheet renders
    // from these; null means the shop takes mobile money on their personal
    // number instead (the sheet says so honestly). momoMerchantName is the
    // name the code brings on the telco's confirm screen - the shop states
    // it so buyers compare screen to sheet, not screen to shop name.
    momoMerchantCode: string | null
    momoNetwork: string | null
    momoMerchantName: string | null
    memberSince: string
    activeCount: number
    checklist: ShopPublicChecklist
    complete: boolean
  }
  listings: ReturnType<typeof serializeListing<ListingWithShop>>[]
  listingPagination: {
    page: number
    pageSize: number
    pageCount: number
    total: number
  }
}

// The shop workspace should never download hundreds of full listing records at once.
// Buyers still see the complete catalogue through explicit pagination.
const SHOP_LISTING_PAGE_SIZE = 24

// A shop's public identity code: "MD-" + 4 digits, like a mobile-money till
// number. Assigned once (on profile creation or by the backfill script) and
// NEVER regenerated - the code is how buyers and printed QR posters find the
// exact shop even when two shops share a name.
export async function generateShopCode(): Promise<string> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const candidate = `MD-${String(Math.floor(Math.random() * 10_000)).padStart(4, '0')}`
    const clash = await db.businessProfile.findUnique({
      where: { shopCode: candidate },
      select: { id: true },
    })
    if (!clash) return candidate
  }
  // 10,000 slots - statistically unreachable at any realistic shop count.
  throw new Error('Could not allocate a unique shop code')
}

// Buyers punch in a code like a mobile-money till number (normalizeShopCode
// in lib/format.ts canonicalizes the typed text) - the match against the
// stored code stays EXACT, so a mistyped number never lands on a stranger's
// shop.

export interface ShopLookupResult {
  id: string
  name: string
  photoUrl: string | null
  area: string | null
  county: string | null
  country: string
  shopCode: string
}

// Public code lookup: type a till number, get that shop. Returns only what a
// result card needs (no phone, no contact details) - the full page comes
// from /api/shops/[id] once the buyer taps through.
export async function lookupShopByCode(raw: string): Promise<ShopLookupResult | null> {
  const code = normalizeShopCode(raw)
  if (!code) return null
  const row = await db.businessProfile.findUnique({
    where: { shopCode: code, user: { is: publicShopOwnerWhere } },
    select: {
      businessName: true,
      photoUrl: true,
      coverPhotoUrl: true,
      area: true,
      county: true,
      shopCode: true,
      user: { select: { id: true, name: true, country: true } },
    },
  })
  if (!row) return null
  return {
    id: row.user.id,
    name: row.businessName?.trim() || row.user.name,
    photoUrl: row.photoUrl ?? row.coverPhotoUrl ?? null,
    area: row.area ?? null,
    county: row.county ?? null,
    country: row.user.country ?? 'UG',
    shopCode: row.shopCode as string,
  }
}

// Load a shop page by the owner's user id. Public - buyers never sign in.
// Overdue listings are expired first so the catalogue only shows real stock.
export async function getShopPage(userId: string, page = 1, rawSearchQuery = ''): Promise<ShopPageData | null> {
  const safePage = Math.max(1, Math.min(10_000, Math.trunc(page) || 1))
  const skip = (safePage - 1) * SHOP_LISTING_PAGE_SIZE
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      phone: true,
      suspendedAt: true,
      country: true,
      createdAt: true,
      profile: true,
    },
  })
  if (!user || user.suspendedAt || (user.profile && (user.profile.moderationStatus !== 'ACTIVE' || !user.profile.retailStorefrontEnabled))) return null

  let currentUser: Awaited<ReturnType<typeof getSessionUser>> = null
  if (mediaTestingModeEnabled()) {
    try { currentUser = await getSessionUser() } catch { currentUser = null }
  }
  const canViewPrivateTestMedia = Boolean(currentUser && isMediaTestAdmin(currentUser.id, isAdminUser(currentUser)))
  const canLoadMedia = mediaTestingModeEnabled() ? canViewPrivateTestMedia : mediaPublishingEnabled()

  const now = new Date()
  const activeListingsWhere = { userId, status: 'ACTIVE' as const, ...activeListingExpiryFilter(now) }
  // Search the complete active catalogue using the same word-matching rules as
  // the public shop-code page. Only lightweight fields are loaded for matching;
  // full listing records are fetched only for the current result page.
  const searchQuery = normalizeShopSearchQuery(rawSearchQuery)
  let matchedListingIds: string[] | null = null
  if (searchQuery) {
    const candidates = await db.listing.findMany({
      where: activeListingsWhere,
      select: {
        id: true,
        title: true,
        area: true,
        county: true,
        category: true,
        taxonomyId: true,
        brand: true,
        model: true,
        attributes: true,
      },
    })
    matchedListingIds = candidates.filter((candidate) => {
      const taxonomy = candidate.taxonomyId ? findTaxonomyNode(candidate.taxonomyId) : undefined
      return shopProductMatchesQuery({
        title: candidate.title,
        place: candidate.area ? `${candidate.area}, ${candidate.county}` : candidate.county,
        group: taxonomy?.label ?? categoryLabel(candidate.category),
        brand: candidate.brand,
        model: candidate.model,
        attributes: shopSearchAttributes(candidate.attributes),
      }, searchQuery)
    }).map((candidate) => candidate.id)
  }
  const pageListingsWhere = matchedListingIds === null
    ? activeListingsWhere
    : { ...activeListingsWhere, id: { in: matchedListingIds } }
  const [listings, activeCount, showroomItems, standaloneShowrooms, media] = await Promise.all([
    db.listing.findMany({
      where: pageListingsWhere,
      orderBy: [{ refreshedAt: 'desc' }, { id: 'desc' }],
      skip,
      take: SHOP_LISTING_PAGE_SIZE,
      include: SHOP_OWNER_INCLUDE,
    }),
    db.listing.count({ where: activeListingsWhere }),
    db.showroomItem.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        price: true,
        currency: true,
        availability: true,
        photoUrl: true,
        createdAt: true,
      },
    }),
    db.shopShowroom.findMany({
      where: { userId, status: 'PUBLISHED', publishedAt: { lte: now } },
      orderBy: { publishedAt: 'desc' },
      take: 6,
      select: { slug: true, title: true, headline: true, coverPhotoUrl: true },
    }),
    canLoadMedia ? db.merchantMedia.findMany({
      where: { ownerId: userId, scope: 'SHOP', status: 'PUBLISHED', moderationStatus: 'APPROVED' },
      orderBy: { publishedAt: 'desc' },
      take: 12,
      select: { id: true, kind: true, canonicalUrl: true, caption: true, durationSeconds: true, visibility: true, createdAt: true },
    }) : Promise.resolve([]),
  ])

  const profile = user.profile
  const checklist = shopProfileChecklistFor(profile)
  const country = user.country ?? 'UG'

  return {
    media: media.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
    standaloneShowrooms,
    showroomItems: showroomItems.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
    })),
    shop: {
      id: user.id,
      // The admin mark is derived only from the server-side ADMIN_USER_IDS allowlist.
      isAdmin: isAdminUser(user),
      // The shop name the seller chose - the account name is the fallback.
      name: profile?.businessName?.trim() || user.name,
      photoUrl: profile?.photoUrl ?? null,
      coverPhotoUrl: profile?.coverPhotoUrl ?? null,
      websiteUrl: profile?.websiteUrl ?? null,
      category: profile?.category ?? null,
      description: profile?.description ?? null,
      hours: profile?.hours ?? null,
      area: profile?.area ?? null,
      county: profile?.county ?? null,
      country,
      // The shop's contact numbers - the same ones buyers call from listings.
      phone: profile?.phone ?? user.phone,
      whatsapp: profile?.whatsapp ?? null,
      // No phone-verification challenge exists yet. Never infer ownership
      // from matching strings; the UI must not show a confirmation badge.
      phoneConfirmed: false,
      shopCode: profile?.shopCode ?? null,
      momoMerchantCode: profile?.momoMerchantCode ?? null,
      momoNetwork: profile?.momoNetwork ?? null,
      momoMerchantName: profile?.momoMerchantName ?? null,
      memberSince: user.createdAt.toISOString(),
      activeCount,
      checklist,
      complete: shopProfileChecklistComplete(checklist),
    },
    listings: listings.map(serializeListing),
    listingPagination: {
      page: safePage,
      pageSize: SHOP_LISTING_PAGE_SIZE,
      pageCount: Math.max(1, Math.ceil((matchedListingIds === null ? activeCount : matchedListingIds.length) / SHOP_LISTING_PAGE_SIZE)),
      total: matchedListingIds === null ? activeCount : matchedListingIds.length,
    },
  }
}

