// Mudaala - client-side API types (mirror of server responses).

import type { ListingType, ListingStatus } from './constants'

// ---- Session token (Bearer channel) ----
// The Bearer channel is a legacy, explicit opt-in for preview environments
// where cookie behavior requires it. Production should remain cookie-only; the
// server response capability header clears any old localStorage token.
const SESSION_TOKEN_KEY = 'mudaala_session_token'
const SESSION_CHANGE_KEY = 'mudaala_session_changed'

/** Notify other open tabs that the browser's authenticated identity changed. */
export function notifySessionChanged(userId: string | null): void {
  try {
    localStorage.setItem(SESSION_CHANGE_KEY, JSON.stringify({ userId, changedAt: Date.now() }))
  } catch {
    // The current tab still clears its own query cache; storage may be unavailable.
  }
}

export function storeSessionToken(token: string): void {
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, token)
  } catch {
    // Private-mode storage failures fall back to the cookie channel.
  }
}

function getStoredSessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY)
  } catch {
    return null
  }
}

export function clearSessionToken(): void {
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY)
  } catch {
    // ignore
  }
}

export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  // FormData (photo uploads) must keep the browser-generated multipart
  // boundary - never stamp a JSON content-type over it.
  const isMultipart = typeof FormData !== 'undefined' && init?.body instanceof FormData
  if (!headers.has('Content-Type') && init?.body && !isMultipart) headers.set('Content-Type', 'application/json')
  const token = getStoredSessionToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await fetch(input, { ...init, headers })
  if (res.headers.get('x-mudaala-bearer-auth') === 'disabled') clearSessionToken()

  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    // Non-JSON response (proxy error, empty body) - treat as failure.
  }

  // Self-heal: a 401 from an authenticated endpoint means the stored token is
  // dead (server-side revoked/expired). Drop it so the UI shows signed-out
  // truthfully instead of sending a stale token forever. Login/register are
  // exempt - a 401 there is just "wrong password".
  if (res.status === 401 && !String(input).startsWith('/api/auth/login') && !String(input).startsWith('/api/auth/register')) {
    clearSessionToken()
  }

  if (!res.ok) {
    const shape = (body ?? {}) as ApiErrorShape
    const err = new Error(shape.error || `Request failed (${res.status})`) as Error & {
      status?: number
      fields?: Record<string, string>
    }
    err.status = res.status
    err.fields = shape.fields
    throw err
  }
  return body as T
}

export interface ListingVariantT {
  id: string
  label: string
  options: Record<string, string>
  sku: string | null
  price: number | null
  stockQuantity: number | null
  trackInventory: boolean
  availabilityStatus: 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'
  photos: string[]
  sortOrder: number
}

export interface Listing {
  id: string
  userId: string
  type: ListingType
  title: string
  description: string
  category: string
  taxonomyId?: string | null
  /** Shared catalogue identity; the row remains a merchant-specific offer. */
  canonicalProductId?: string | null
  /** Minimal relation counts used to avoid hiding distinct variants or inventory records. */
  _count?: { variants: number; businessProducts: number }
  brand?: string | null
  model?: string | null
  attributes?: Record<string, string | number | boolean> | null
  price: number | null
  compareAtPrice: number | null
  currency: string
  priceNegotiable: boolean
  unit: string | null
  quantity: number | null
  county: string
  country: string
  area: string | null
  contactPhone: string
  contactWhatsapp: string | null
  photos: string[]
  photoMetadata?: { url: string; width: number; height: number; dominantColor: string }[]
  status: ListingStatus
  availabilityStatus?: 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'
  availabilityUpdatedAt?: string | null
  viewCount: number
  publishedAt: string
  refreshedAt: string
  expiresAt: string
  /** Public capability flag; never contains a Telegram ID or chat address. */
  telegramContactEnabled?: boolean
  variants?: ListingVariantT[]
}

export interface BusinessProfileT {
  id: string
  userId: string
  businessName: string
  photoUrl: string | null
  coverPhotoUrl?: string | null
  websiteUrl?: string | null
  category: string | null
  description: string | null
  county: string | null
  area: string | null
  phone: string
  whatsapp: string | null
  hours: string | null
  verified: boolean
  /** Public identity code ("MD-4821") - assigned once, never changes. */
  shopCode: string | null
  /** Self-reported mobile-money merchant identity (pay sheet). */
  momoMerchantCode: string | null
  momoNetwork: string | null
  /** The name the code brings on the telco's confirm screen, as the shop
   *  stated it. Null when the shop has not told us. */
  momoMerchantName: string | null
  /** Shop spot, pre-rounded to ~100 m server-side. Null when not shared. */
  lat: number | null
  lng: number | null
}

interface ListingOwner {
  id: string
  name: string
  phone: string
  createdAt: string
  profile: BusinessProfileT | null
}

// Shop identity attached to search/browse results - who is selling this?
// profile.area/county let the browse feed disambiguate same-name shops;
// profile.lat/lng (blurred to ~100 m) power "Near me" distance chips.
export interface ListingShopOwner {
  id: string
  name: string
  profile: {
    businessName: string
    photoUrl: string | null
    coverPhotoUrl?: string | null
    category: string | null
    area: string | null
    county: string | null
    lat: number | null
    lng: number | null
  } | null
}

export type ListingWithShop = Listing & { user: ListingShopOwner }

export interface ListingDetail extends Listing {
  user: ListingOwner
}

// The seller's shop display name: the named business profile wins, otherwise
// the account name. This is what buyers see on the listing.
export function shopName(owner: { name: string; profile: { businessName: string } | null }): string {
  return owner.profile?.businessName?.trim() || owner.name
}

export interface SavedSearchT {
  id: string
  name: string
  queryJson: string
  lastMatchCount: number
  lastCheckedAt: string
  createdAt: string
}

export interface NotificationT {
  id: string
  type: string
  category: 'GENERAL' | 'GROWTH' | 'SYSTEM' | 'SOCIAL'
  priority: 'LOW' | 'NORMAL' | 'HIGH'
  title: string
  body: string
  listingId: string | null
  actionUrl: string | null
  actionLabel: string | null
  source: string | null
  read: boolean
  scheduledFor: string | null
  snoozedUntil: string | null
  archivedAt: string | null
  dismissedAt: string | null
  completedAt: string | null
  createdAt: string
}

export interface SessionUser {
  id: string
  name: string
  phone: string
  country: string
  createdAt: string
  /** Server-derived from the admin phone allowlist; never user-editable. */
  isAdmin: boolean
  googleLinked?: boolean
}

export interface ListingsPage {
  // Search/browse results carry the seller identity (shop name, photo, area)
  // so buyers can see WHO sells on every card.
  items: (Listing & { user?: ListingShopOwner })[]
  total: number
  page: number
  pageSize: number
  pageCount: number
}

export interface RecentListingsCursorPosition {
  publishedAt: string
  id: string
}

export interface RecentListingsCursor {
  local: RecentListingsCursorPosition | null
  nationwide: RecentListingsCursorPosition | null
  localDone: boolean
}

export interface RecentListingsResponse {
  items: (Listing & { user?: ListingShopOwner })[]
  nextCursor: string | null
}

// ---- Shop page (public catalogue) ----
export interface ShopChecklistT {
  photo: boolean
  description: boolean
  area: boolean
  hours: boolean
  whatsapp: boolean
  notifications: boolean
}

/** Public shop pages expose profile completeness, never device subscription state. */
export type ShopPublicChecklistT = Omit<ShopChecklistT, 'notifications'>

interface ShopInfo {
  id: string
  name: string
  /** Server-derived admin badge; not the shop's self-reported verification flag. */
  isAdmin: boolean
  photoUrl: string | null
  coverPhotoUrl?: string | null
  websiteUrl: string | null
  category: string | null
  description: string | null
  hours: string | null
  area: string | null
  county: string | null
  country: string
  phone: string
  whatsapp: string | null
  /** True only when the displayed phone IS the seller's login line. */
  phoneConfirmed: boolean
  /** Public identity code ("MD-4821") - stable for the life of the shop. */
  shopCode: string | null
  /** Self-reported merchant code + network for the pay sheet. Null when the
   *  shop takes mobile money on their personal number instead. */
  momoMerchantCode: string | null
  momoNetwork: string | null
  /** The name the code brings, as the shop stated it. Null when the shop
   *  has not told us - the sheet then says so instead of implying the shop
   *  name will show up. */
  momoMerchantName: string | null
  memberSince: string
  activeCount: number
  checklist: ShopPublicChecklistT
  complete: boolean
}

export interface ShopShowroomItemT {
  id: string
  title: string
  description: string
  category: string
  price: number | null
  currency: string
  availability: 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'SAMPLE_ONLY'
  photoUrl: string | null
  createdAt: string
}

export interface ShopListingPagination {
  page: number
  pageSize: number
  pageCount: number
  total: number
}

export interface ShopMediaItemT {
  id: string
  kind: 'IMAGE' | 'VIDEO'
  canonicalUrl: string | null
  caption: string | null
  durationSeconds: number | null
  visibility: 'SHOP_ONLY' | 'DISCOVERY'
  createdAt: string
}

export interface ShopPage {
  shop: ShopInfo
  media: ShopMediaItemT[]
  listings: Listing[]
  listingPagination: ShopListingPagination
  showroomItems: ShopShowroomItemT[]
  standaloneShowrooms: { slug: string; title: string; headline: string | null; coverPhotoUrl: string | null }[]
}

/** Result of punching a MD-XXXX code into /api/shops/lookup - card-slim on
 * purpose: no phone/contact details, the shop page has those after a tap. */
export interface ShopLookupResult {
  id: string
  name: string
  photoUrl: string | null
  area: string | null
  county: string | null
  country: string
  shopCode: string
}

export interface ShopLookupResponse {
  shop: ShopLookupResult
}

export interface ShopNameSearchResult {
  id: string
  name: string
  photoUrl: string | null
  area: string | null
  county: string | null
  country: string
}

export interface ShopNameSearchResponse {
  shops: ShopNameSearchResult[]
}

// ---- Home dashboard ----
export interface HomeData {
  user: { firstName: string }
  stats: {
    savedSearches: number
    activeListings: number
    newMatches: number
    lastUpdatedAt: string | null
  }
  savedSearches: { id: string; name: string; queryJson: string; lastMatchCount: number }[]
  staleListings: { id: string; title: string; refreshedAt: string; ageDays: number }[]
  staleCount: number
  location: {
    area: string | null
    county: string | null
    lat: number | null
    lng: number | null
    source: 'profile' | 'listing' | 'none'
  }
}

interface PriceTrendSeries {
  category: string
  categoryLabel: string
  unit: string
  currency: string
  points: { date: string; medianPrice: number; sampleSize: number }[]
}

export interface PriceMover {
  category: string
  categoryLabel: string
  unit: string
  currency: string
  firstMedian: number
  lastMedian: number
  pct: number
  sampleSize: number
  direction: 'up' | 'down'
}

export interface PriceTrendsData {
  series: PriceTrendSeries[]
  movers: PriceMover[]
  source: string
  minSample: number
}

interface ApiErrorShape {
  error: string
  fields?: Record<string, string>
}

// Typed fetch helpers - a failed request NEVER resolves as success.
export const apiGet = apiFetch
export function apiPost<T>(url: string, data?: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) })
}

export function apiPatch<T>(url: string, data: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'PATCH', body: JSON.stringify(data) })
}

export function apiPut<T>(url: string, data: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'PUT', body: JSON.stringify(data) })
}

export function apiDelete<T>(url: string): Promise<T> {
  return apiFetch<T>(url, { method: 'DELETE' })
}

// DELETE with a JSON body (the account door needs the password on the way out).
export function apiDeleteJson<T>(url: string, data: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'DELETE', body: JSON.stringify(data) })
}
