'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, SlidersHorizontal, Bookmark, X, ChevronLeft, ChevronRight, Hash, Heart, MapPin, Play, Info, Store } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { apiFetch, apiGet, apiPost } from '@/lib/client'
import type { ListingsPage, ShopLookupResponse, ShopNameSearchResponse, ListingDetail as ListingDetailT, Listing, ListingShopOwner as ListingShopOwnerT, ShopPage as ShopPageT } from '@/lib/client'
import { normalizeShopName, normalizeShopCode } from '@/lib/format'
import { haversineMeters, formatDistance } from '@/lib/geo'
import { CATEGORIES, COUNTIES, UNITS, categoryLabel } from '@/lib/constants'
import { getSearchTermGroups, parseLocationIntent, parseSearchIntent } from '@/lib/search'
import { useAppStore, filtersToQuery, DEFAULT_FILTERS } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { useCategoryPreferences } from '@/hooks/use-category-preferences'
import { lovedScopeForUser, unlove, useLovedIds } from '@/lib/loved'
import { useAddToBasket } from './basket-hooks'
import { ListingBlock, HeartButton } from './listing-card'
import { RecentlyAddedShelf } from './recently-added-shelf'
import { DailyDropShelf } from './daily-drop-shelf'
import { HomeProductHero, SPOTLIGHT_SIZE } from './home-product-hero'
import { BuyerBoards } from './buyer-boards'
import { ListingGridSkeleton } from './skeletons'
import { EmptyState } from './empty-state'
import { PlaceholderTile } from './placeholder-tile'
import { copy } from '@/lib/copy'
import QRCode from 'react-qr-code'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { chooseFeaturedShopId, eligibleFeaturedShopIds, FEATURED_SHOP_ROTATION_INTERVAL_MS } from '@/lib/featured-shop-rotation'
import { BrowseDiscoveryScope, ShopBlock, ShopDirectoryResults, type BrowseDiscoveryScopeValue } from './browse-discovery-scope'
import { getShopShuffleSeed, groupShopsByCategory, sampleShops, shopCategoryLabel } from '@/lib/shop-sampling'

// Two shops can legally share a name - when they appear in the SAME feed,
// suffix each with their area so buyers tap the right one. The shop's own
// location wins (profile area → district), falling back to the listing's.
function computeShopLabels(items: ListingsPage['items'] | undefined): Map<string, string> {
  const labels = new Map<string, string>()
  if (!items) return labels

  const ownerIdsByName = new Map<string, Set<string>>()
  for (const listing of items) {
    const owner = listing.user
    const name = owner?.profile?.businessName?.trim() || owner?.name
    if (!owner || !name) continue
    const key = normalizeShopName(name)
    const ids = ownerIdsByName.get(key) ?? new Set<string>()
    ids.add(owner.id)
    ownerIdsByName.set(key, ids)
  }

  for (const listing of items) {
    const owner = listing.user
    const name = owner?.profile?.businessName?.trim() || owner?.name
    if (!owner || !name) continue
    const ids = ownerIdsByName.get(normalizeShopName(name))
    if (!ids || ids.size < 2) continue
    const area = owner.profile?.area || owner.profile?.county || listing.county
    labels.set(listing.id, area ? `${name} · ${area}` : name)
  }
  return labels
}

// "Near me" state machine: idle → locating → on. Denied/unsupported falls
// back to idle with a gentle hint - browsing works fully without location.
type NearMeStatus = 'idle' | 'locating' | 'on' | 'denied'

interface NearMeState {
  status: NearMeStatus
  lat: number | null
  lng: number | null
}

const NEARME_IDLE: NearMeState = { status: 'idle', lat: null, lng: null }

// Browse - the primary user task: find who buys/sells what, nearby.
export function ListingsBrowse() {
  const { filters, setFilters, resetFilters, navigate } = useAppStore()
  const { orderedCategories, preferredCategory, recordCategorySelection, resetCategoryPreferences, hasCategoryPreferences } = useCategoryPreferences()
  const addToBasket = useAddToBasket()
  const { user } = useSession()
  const lovedScope = lovedScopeForUser(user?.id)
  const lovedIds = useLovedIds(lovedScope)
  const [lovedOnly, setLovedOnly] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [personalizedDiscoveryEnabled, setPersonalizedDiscoveryEnabled] = useState(true)
  const [discoveryScope, setDiscoveryScope] = useState<BrowseDiscoveryScopeValue>('all')
  const [searchInput, setSearchInput] = useState(filters.q)
  const [recentCounty, setRecentCounty] = useState('')
  const [recentShelfState, setRecentShelfState] = useState<{ ids: string[]; ready: boolean }>({ ids: [], ready: false })
  const [nearMe, setNearMe] = useState<NearMeState>(NEARME_IDLE)
  const nearOn = nearMe.status === 'on' && nearMe.lat !== null && nearMe.lng !== null
  const reportRecentShelfIds = useCallback((ids: string[], ready: boolean) => {
    setRecentShelfState((current) => {
      const unchanged = current.ready === ready && current.ids.length === ids.length
        && current.ids.every((id, index) => id === ids[index])
      return unchanged ? current : { ids, ready }
    })
  }, [])

  // Debounced search input → store. Typing is a different intent than
  // shortlisting, so it also steps out of Loved mode.
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.q) {
        setFilters({ q: searchInput })
        setLovedOnly(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [searchInput, filters.q, setFilters])

  // Search filtering stays responsive at 350ms; intent measurement waits
  // until the actual input has been unchanged for 1.2s. This prevents paused
  // typing prefixes from becoming separate demand events. Clearing or changing
  // the input cancels the pending timer immediately.
  const trackedSearches = useRef(new Set<string>())
  useEffect(() => {
    const query = searchInput.trim()
    if (discoveryScope === 'shops' || query.length < 2 || trackedSearches.current.has(query)) return

    const timer = setTimeout(() => {
      if (trackedSearches.current.has(query)) return
      trackedSearches.current.add(query)
      // The endpoint stores only bounded word aggregates, never the phrase
      // or buyer identity. Telemetry must never block Browse filtering.
      void apiPost('/api/marketplace-search-analytics', { query }).catch(() => undefined)
    }, 1200)

    return () => clearTimeout(timer)
  }, [searchInput, discoveryScope])

  // Location is requested ONLY on this tap - never on app open, so nobody is
  // greeted by a permission wall. Denial keeps the whole feed usable.
  function toggleNearMe() {
    if (nearMe.status === 'locating') return
    if (nearOn) {
      setNearMe(NEARME_IDLE)
      if (filters.sort === 'nearest') setFilters({ sort: 'discovery' })
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setNearMe({ status: 'denied', lat: null, lng: null })
      return
    }
    setNearMe({ status: 'locating', lat: null, lng: null })
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNearMe({ status: 'on', lat: pos.coords.latitude, lng: pos.coords.longitude })
        setFilters({ sort: 'nearest' })
      },
      () => setNearMe({ status: 'denied', lat: null, lng: null }),
      // Low accuracy is a feature: network positioning is faster and kinder
      // to cheap-phone batteries than GPS, and market-level blur is all the
      // "nearest first" ordering needs.
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const locationIntent = useMemo(() => parseLocationIntent(filters.q), [filters.q])
  const searchIntent = useMemo(() => parseSearchIntent(locationIntent.text), [locationIntent.text])
  const inferredSearchCategories = useMemo(
    () => [...new Set(getSearchTermGroups(searchIntent.text).flatMap((group) => group.categories))],
    [searchIntent.text],
  )
  const priceIntentHint = searchIntent.minPrice !== undefined && searchIntent.maxPrice !== undefined
    ? `Price range: UGX ${searchIntent.minPrice.toLocaleString('en-UG')} - ${searchIntent.maxPrice.toLocaleString('en-UG')}`
    : searchIntent.maxPrice !== undefined
      ? `Up to UGX ${searchIntent.maxPrice.toLocaleString('en-UG')}`
      : searchIntent.minPrice !== undefined
        ? `From UGX ${searchIntent.minPrice.toLocaleString('en-UG')}`
        : ''
  const priceSortHint = !filters.sortExplicit && (filters.sort === 'newest' || !filters.sort) && searchIntent.sort === 'price_asc'
    ? 'Lowest-priced matches first'
    : !filters.sortExplicit && (filters.sort === 'newest' || !filters.sort) && searchIntent.sort === 'price_desc'
      ? 'Higher-priced matches first'
      : ''

  const query = filtersToQuery(filters)
  // A code-shaped query ("dk 2623", "MD-2623") is a till-number punch, not a
  // text search - canonicalize it and look the shop up directly. Anything
  // else keeps flowing through the normal listing search.
  const codeQuery = useMemo(() => (filters.q ? (normalizeShopCode(filters.q) ?? '') : ''), [filters.q])
  // Buyer coordinates ride on the URL (never persisted anywhere) and are part
  // of the cache key so toggling Near me refetches in the new order.
  const nearParams =
    nearOn && nearMe.lat !== null && nearMe.lng !== null ? `&lat=${nearMe.lat}&lng=${nearMe.lng}` : ''
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['listings', query, nearParams],
    enabled: discoveryScope !== 'shops',
    queryFn: () => apiGet<ListingsPage>(`/api/listings?${query}${nearParams}`),
    // Retry transient transport/edge/server failures, not client errors such as
    // invalid filters or an expired session. This helps cold Browse loads recover
    // without forcing the user to refresh the whole page.
    retry: (failureCount, err) => {
      const status = (err as Error & { status?: number }).status
      return failureCount < 2 && (status === undefined || status === 429 || status >= 500)
    },
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 4000),
    placeholderData: (prev) => prev,
  })

  const codeLookup = useQuery({
    queryKey: ['shop-code', codeQuery],
    queryFn: () => apiGet<ShopLookupResponse>(`/api/shops/lookup?code=${encodeURIComponent(codeQuery)}`),
    enabled: codeQuery !== '',
    // A code either exists or it doesn't - the first honest answer is final.
    retry: false,
  })
  const codeShop = codeQuery !== '' && codeLookup.data ? codeLookup.data.shop : null

  const shopLabels = useMemo(() => computeShopLabels(data?.items), [data])

  const discoveryFeedItems = data?.items ?? []
  const excludedHomeListingIds = useMemo(
    () => [...new Set(discoveryFeedItems.map((listing) => listing.id))].slice(0, 30),
    [discoveryFeedItems],
  )

  // Turn the mixed discovery feed into real category shelves. Only categories
  // represented by actual listings are rendered; no placeholder inventory.
  const discoveryCategoryGroups = useMemo(() => {
    const rank = new Map<string, number>()
    orderedCategories.forEach((category, index) => rank.set(category.key, index))
    const groups = new Map<string, typeof discoveryFeedItems>()
    for (const item of discoveryFeedItems) {
      const key = item.category || 'other'
      const current = groups.get(key) ?? []
      current.push(item)
      groups.set(key, current)
    }
    return [...groups.entries()]
      .sort(([a], [b]) => {
        const rankA = rank.get(a) ?? Number.MAX_SAFE_INTEGER
        const rankB = rank.get(b) ?? Number.MAX_SAFE_INTEGER
        return rankA - rankB || categoryLabel(a).localeCompare(categoryLabel(b))
      })
      .map(([key, items]) => ({ key, label: categoryLabel(key), items }))
  }, [discoveryFeedItems, orderedCategories])

  // Distance chips - computed from the same blurred coords the server used,
  // so the label a buyer reads always matches the order they see.
  const distanceLabels = useMemo(() => {
    const map = new Map<string, string>()
    if (!data || nearMe.lat === null || nearMe.lng === null) return map
    for (const listing of data.items) {
      const spot = listing.user?.profile
      if (!spot || spot.lat === null || spot.lng === null) continue
      map.set(listing.id, formatDistance(haversineMeters({ lat: nearMe.lat, lng: nearMe.lng }, { lat: spot.lat, lng: spot.lng })))
    }
    return map
  }, [data, nearMe.lat, nearMe.lng])

  const activeFilterCount = [
    filters.type !== 'any' ? 1 : 0,
    filters.category !== 'any' ? 1 : 0,
    filters.county !== 'any' ? 1 : 0,
    filters.unit !== 'any' ? 1 : 0,
    filters.minPrice !== '' ? 1 : 0,
    filters.maxPrice !== '' ? 1 : 0,
  ].reduce<number>((a, b) => a + b, 0)

  // Keep the actual applied choices visible after the filter dialog closes.
  // Each chip removes only its own constraint, so buyers can refine without
  // reopening the dialog or remembering what they selected.
  const appliedFilterChips: { key: string; label: string; clear: () => void }[] = []
  if (filters.type !== 'any') {
    appliedFilterChips.push({
      key: 'type',
      label: filters.type === 'OFFER' ? 'Offers' : 'Requests',
      clear: () => setFilters({ type: 'any' }),
    })
  }
  if (filters.category !== 'any') {
    appliedFilterChips.push({
      key: 'category',
      label: categoryLabel(filters.category),
      clear: () => setFilters({ category: 'any' }),
    })
  }
  if (filters.county !== 'any') {
    appliedFilterChips.push({
      key: 'county',
      label: filters.county,
      clear: () => setFilters({ county: 'any' }),
    })
  }
  if (filters.unit !== 'any') {
    const selectedUnit = UNITS.find((unit) => unit.key === filters.unit)?.label ?? filters.unit
    appliedFilterChips.push({
      key: 'unit',
      label: `Per ${selectedUnit}`,
      clear: () => setFilters({ unit: 'any' }),
    })
  }
  if (filters.minPrice !== '') {
    appliedFilterChips.push({
      key: 'minPrice',
      label: `Min ${filters.minPrice}`,
      clear: () => setFilters({ minPrice: '' }),
    })
  }
  if (filters.maxPrice !== '') {
    appliedFilterChips.push({
      key: 'maxPrice',
      label: `Max ${filters.maxPrice}`,
      clear: () => setFilters({ maxPrice: '' }),
    })
  }

  // Discovery is inserted only into the unfiltered first-page feed. A search
  // or explicit filter stays focused on the results the buyer asked for.
  const showDiscoverySections = discoveryScope !== 'shops' && !filters.q.trim() && activeFilterCount === 0 && (data?.page ?? 1) === 1
  // Shop discovery is independent of the current product page: include
  // public shops with active listings OR real showroom items, grouped by
  // the merchant's declared business category.
  const discoveryQuery = useQuery({
    queryKey: ['browse-shop-directory'],
    enabled: showDiscoverySections || (discoveryScope === 'shops' && !locationIntent.text.trim() && codeQuery === ''),
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: () => apiGet<ShopDiscoveryResponse>('/api/shops/discover?directory=1'),
  })
  // Reuse the buyer's saved category order to prioritize relevant shop circles.
  const mediaDiscoveryQuery = useQuery({
    queryKey: ['merchant-media-discovery'],
    enabled: showDiscoverySections,
    staleTime: 60_000,
    retry: 1,
    queryFn: () => apiGet<MediaDiscoveryResponse>('/api/media/discovery'),
  })

  // Keep only the public hero listing ID in this tab session. Never persist
  // account preferences, a buyer identity or precise location coordinates.
  const homeHeroSessionKey = `mudaala:home-hero:v1:${personalizedDiscoveryEnabled ? 'personal' : 'general'}:${preferredCategory ?? 'all'}:${nearOn ? 'near' : 'national'}`

  // Recommendations use only explicit account signals. Location is attached
  // only while the buyer has actively enabled Near me; the server never stores it.
  const buyerRecommendationsQuery = useQuery({
    queryKey: [
      'buyer-recommendations', nearOn, nearMe.lat, nearMe.lng, preferredCategory,
      personalizedDiscoveryEnabled, excludedHomeListingIds.join(','), homeHeroSessionKey,
    ],
    enabled: showDiscoverySections,
    staleTime: 120_000,
    retry: 1,
    queryFn: () => {
      const params = new URLSearchParams()
      if (nearOn && nearMe.lat !== null && nearMe.lng !== null) {
        params.set('lat', String(nearMe.lat))
        params.set('lng', String(nearMe.lng))
      }
      if (preferredCategory) params.set('category', preferredCategory)
      if (!personalizedDiscoveryEnabled) params.set('personalize', '0')
      if (excludedHomeListingIds.length) params.set('exclude', excludedHomeListingIds.join(','))
      try {
        const selectedHeroId = sessionStorage.getItem(homeHeroSessionKey)
        if (selectedHeroId) params.set('hero', selectedHeroId)
      } catch {
        // Storage may be unavailable; the server still chooses a deterministic hero.
      }
      // Randomize a privacy-safe 50/50 tab-session cohort. Half of sessions
      // receive one qualified exploration slot (one of five cards = ~10% of
      // all Spotlight placements); the other half retain the ranked control.
      let explorationVariant: 'control' | 'explore' = 'control'
      try {
        const experimentKey = 'mudaala:spotlight-exploration:v1'
        const storedVariant = sessionStorage.getItem(experimentKey)
        if (storedVariant === 'control' || storedVariant === 'explore') {
          explorationVariant = storedVariant
        } else {
          explorationVariant = Math.random() < 0.5 ? 'explore' : 'control'
          sessionStorage.setItem(experimentKey, explorationVariant)
        }
      } catch {
        // If session storage is unavailable, fail closed to the control ranking.
      }
      if (explorationVariant === 'explore') params.set('explore', '1')
      params.set('limit', '17')
      return apiGet<BuyerRecommendationsResponse>(`/api/recommendations?${params.toString()}`)
    },
  })
  useEffect(() => {
    if (!showDiscoverySections || !buyerRecommendationsQuery.data) return
    try {
      const selected = buyerRecommendationsQuery.data.hero?.id
      if (selected) sessionStorage.setItem(homeHeroSessionKey, selected)
      else sessionStorage.removeItem(homeHeroSessionKey)
    } catch {
      // Rendering still succeeds when browser storage is disabled.
    }
  }, [showDiscoverySections, buyerRecommendationsQuery.data, homeHeroSessionKey])

  const heroListing = buyerRecommendationsQuery.data?.hero ?? null
  const recommendationItems = buyerRecommendationsQuery.data?.items ?? []
  const spotlight = [...(heroListing ? [heroListing] : []), ...recommendationItems.filter((listing) => listing.id !== heroListing?.id)]
    .filter((listing) => listing.photos.length > 0)
    .slice(0, SPOTLIGHT_SIZE)
  const gridItems = recommendationItems.filter((listing) => !spotlight.some((featured) => featured.id === listing.id))
  const homeShelfExcludedIds = useMemo(() => [...new Set([
    ...excludedHomeListingIds,
    ...(heroListing ? [heroListing.id] : []),
    ...recommendationItems.map((listing) => listing.id),
  ])], [excludedHomeListingIds, heroListing?.id, recommendationItems])
  const dailyDropExcludedIds = useMemo(
    () => [...new Set([...homeShelfExcludedIds, ...recentShelfState.ids])],
    [homeShelfExcludedIds, recentShelfState.ids],
  )
  const discoveryShops = useMemo(() => {
    const rank = new Map<string, number>()
    orderedCategories.forEach((category, index) => rank.set(category.key, index))
    return [...(discoveryQuery.data?.shops ?? [])].sort(
      (a, b) => (rank.get(a.category ?? '') ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.category ?? '') ?? Number.MAX_SAFE_INTEGER),
    )
  }, [discoveryQuery.data?.shops, orderedCategories])

  // Build one marketplace hierarchy: category → products + matching shops.
  // Categories with shops but no current listings still remain discoverable.
  const marketplaceCategoryGroups = useMemo(() => {
    const groups = new Map<string, {
      key: string
      label: string
      items: typeof discoveryFeedItems
      shops: ShopDiscoveryResponse['shops']
    }>()
    for (const group of discoveryCategoryGroups) groups.set(group.key, { ...group, shops: [] })
    for (const shop of discoveryShops) {
      const key = shop.category || 'other'
      const current = groups.get(key)
      if (current) current.shops.push(shop)
      else groups.set(key, { key, label: categoryLabel(key), items: [], shops: [shop] })
    }
    const rank = new Map<string, number>()
    orderedCategories.forEach((category, index) => rank.set(category.key, index))
    return [...groups.values()].sort((a, b) =>
      (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER)
      || a.label.localeCompare(b.label),
    )
  }, [discoveryCategoryGroups, discoveryShops, orderedCategories])

  const renderListingGrid = (items: ListingsPage['items'], primary = false) => items.length > 0 ? (
    <div data-testid={primary ? 'listing-results-grid' : 'listing-feed-grid'} className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
      {items.map((listing, index) => (
        <ListingBlock
          key={listing.id}
          listing={listing}
          shopLabel={shopLabels.get(listing.id)}
          distanceLabel={distanceLabels.get(listing.id)}
          onOpen={(id) => navigate({ name: 'listing', id })}
          onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
          onAdd={addToBasket}
          impressionSurface="browse"
          impressionPosition={index}
        />
      ))}
    </div>
  ) : null

  const renderCategoryShelf = (group: typeof marketplaceCategoryGroups[number], index: number) => (
    <section key={group.key} className="min-w-0 space-y-3" aria-labelledby={`category-${group.key}-heading`}>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 id={`category-${group.key}-heading`} className="text-base font-semibold tracking-tight">{group.label}</h2>
            <span className="text-[11px] text-muted-foreground">
              {group.items.length} {group.items.length === 1 ? 'product' : 'products'} · {group.shops.length} {group.shops.length === 1 ? 'shop' : 'shops'}
            </span>
          </div>
        </div>
        {group.items.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 px-2 text-xs"
            onClick={() => {
              void recordCategorySelection(group.key)
              setFilters({ category: group.key, q: '', page: 1 })
            }}
          >
            View products
          </Button>
        ) : group.shops.length > 0 ? (
          <span className="shrink-0 text-[11px] text-muted-foreground">Shop discovery</span>
        ) : null}
      </div>
      {group.items.length > 0 ? renderListingGrid(group.items, index === 0) : (
        <p className="rounded-md bg-secondary/25 px-2.5 py-2 text-xs text-muted-foreground">
          No products listed in this category yet.
        </p>
      )}
      {group.shops.length > 0 ? (
        <div className="space-y-4 pt-1">
          <ExploreShopsSection
            shops={group.shops}
            loading={discoveryQuery.isLoading}
            onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
          />
          <ExploreShowroomsSection
            shops={group.shops}
            onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
          />
        </div>
      ) : !discoveryQuery.isLoading ? (
        <p className="text-xs text-muted-foreground">No shops in this category yet.</p>
      ) : null}
    </section>
  )

  return (
    <div className="space-y-5">
      <div style={{ top: 'var(--mudaala-header-offset, 4rem)' }} className="sticky z-30 -mx-4 flex gap-2 bg-background/95 px-4 py-3 sm:static sm:mx-0 sm:bg-transparent sm:p-0">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            placeholder={discoveryScope === 'shops' ? 'Search a shop name or MU-CODE' : 'Search products, shops or MU-CODE'}
            className="h-11 min-w-0 pl-9 text-sm"
            maxLength={80}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label={copy.browse.searchLabel}
          />
        </div>
        {discoveryScope !== 'shops' ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowFilters(true)}
            className="h-11 shrink-0 gap-1.5 px-3"
            aria-label={copy.browse.openFiltersAria}
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            <span className="hidden sm:inline">{copy.browse.filters}</span>
            {activeFilterCount > 0 ? (
              <span className="flex size-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
        ) : null}
      </div>

      <BrowseDiscoveryScope
        value={discoveryScope}
        onChange={(value) => {
          setDiscoveryScope(value)
          setLovedOnly(false)
          setShowFilters(false)
        }}
        onFindSuppliers={() => {
          if (searchInput !== filters.q) setFilters({ q: searchInput })
          navigate({ name: 'partnerships', id: 'discover' })
        }}
      />

      {locationIntent.location ? (
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          Showing seller-reported matches in {locationIntent.location.label}. Your current location is not required.
        </p>
      ) : null}
      {discoveryScope !== 'shops' && locationIntent.text.trim() && (inferredSearchCategories.length > 0 || priceIntentHint || priceSortHint) ? (
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {inferredSearchCategories.length > 0
            ? `Also matching ${inferredSearchCategories.map(categoryLabel).join(', ')} products`
            : 'Search filters applied'}
          {priceIntentHint ? ` · ${priceIntentHint}` : ''}
          {priceSortHint ? ` · ${priceSortHint}` : ''}
        </p>
      ) : null}

{discoveryScope !== 'shops' ? (
      <>
      {/* Active filter chips + sort */}
      <div className="browse-filter-scroller flex min-w-0 max-w-full items-center gap-2 overflow-x-auto pb-0.5">
        <div role="group" aria-label="Sort results" className="flex shrink-0 items-center gap-2">
        <Select value={filters.sort} onValueChange={(v) => setFilters({ sort: v as typeof filters.sort })}>
          <SelectTrigger size="sm" className="shrink-0 border-dashed text-muted-foreground" aria-label={copy.browse.sortLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="discovery">Discover</SelectItem>
            <SelectItem value="newest">{copy.browse.sortNewest}</SelectItem>
            {nearOn ? <SelectItem value="nearest">{copy.browse.sortNearest}</SelectItem> : null}
            <SelectItem value="price_asc">{copy.browse.sortPriceAsc}</SelectItem>
            <SelectItem value="price_desc">{copy.browse.sortPriceDesc}</SelectItem>
          </SelectContent>
        </Select>
        </div>
        <div role="group" aria-label="Discovery preferences" className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={nearOn ? 'default' : 'outline'}
          className="shrink-0 gap-1.5"
          onClick={toggleNearMe}
          disabled={nearMe.status === 'locating'}
          aria-pressed={nearOn}
        >
          <MapPin className="size-3.5" aria-hidden />
          {nearMe.status === 'locating' ? copy.browse.nearMeLocating : copy.browse.nearMe}
        </Button>
        <SaveSearchButton />
        {hasCategoryPreferences ? (
          <button
            type="button"
            data-testid="reset-category-preferences"
            onClick={() => { void resetCategoryPreferences() }}
            className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Reset personalised category suggestions"
          >
            Reset suggestions
          </button>
        ) : null}
        {/* Loved - the buyer's shortlist. Same family as Near me: an explicit
            mode chip, count visible at a glance, pressed state unambiguous. */}
        <Button
          type="button"
          size="sm"
          variant={lovedOnly ? 'default' : 'outline'}
          className="shrink-0 gap-1.5"
          onClick={() => setLovedOnly((v) => !v)}
          aria-pressed={lovedOnly}
          aria-label={lovedOnly ? copy.browse.lovedAriaOn : copy.browse.lovedAriaOff(lovedIds.length)}
        >
          <Heart className={cn('size-3.5', lovedOnly && 'fill-current')} aria-hidden />
          {copy.browse.loved}
          {lovedIds.length > 0 ? (
            <span
              className={cn(
                'flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold',
                lovedOnly ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/10 text-primary',
              )}
            >
              {lovedIds.length}
            </span>
          ) : null}
        </Button>
        </div>
        {activeFilterCount > 0 ? (
          <Button type="button" variant="ghost" size="sm" className="shrink-0 gap-1 text-muted-foreground" onClick={resetFilters}>
            <X className="size-3.5" aria-hidden /> {copy.common.clearAll}
          </Button>
        ) : null}
      </div>
      </>
) : null}

      {discoveryScope !== 'shops' && !lovedOnly && codeQuery === '' && appliedFilterChips.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Applied filters">
          <span className="mr-0.5 text-[11px] font-medium text-muted-foreground">Filters applied</span>
          {appliedFilterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.clear}
              aria-label={`Remove ${chip.label} filter`}
              className="inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="truncate">{chip.label}</span>
              <X className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}

{discoveryScope !== 'shops' ? (
      <>
      {nearMe.status === 'denied' ? (
        <p
          role="status"
          className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Location is off. Allow it when the browser asks and shops closest to you come first. You can still browse everything.</span>
        </p>
      ) : null}
      </>
) : null}

{discoveryScope !== 'shops' ? (
        <FilterDialog
          open={showFilters}
          onOpenChange={setShowFilters}
          onCategorySelected={(category) => { void recordCategorySelection(category) }}
        />
      ) : null}

      {discoveryScope !== 'products' && !lovedOnly && codeQuery === '' && locationIntent.text.trim().length >= 2 ? (
        <ShopNameSearchResults
          query={filters.q}
          focusSearch={discoveryScope === 'shops'}
          onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
        />
      ) : null}

      {/* Loved mode replaces the whole feed - the buyer asked for their
          shortlist, not the market. Explicit intent wins over every other
          mode (search, filters, code punch all wait their turn). */}
      {discoveryScope === 'shops' ? (
        codeQuery !== '' ? (
          codeLookup.isLoading ? (
            <p className="text-sm text-muted-foreground" role="status">{copy.browse.codeFinding(codeQuery)}</p>
          ) : codeLookup.isError ? (
            <p role="status" className="text-sm text-muted-foreground">{codeLookup.error instanceof Error ? codeLookup.error.message : copy.browse.codeError}</p>
          ) : codeShop ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground" role="status">{copy.browse.codeShopLabel(codeQuery)}</p>
              <ShopCodeCard shop={codeShop} onOpen={() => navigate({ name: 'shop', id: codeShop.id })} />
            </div>
          ) : (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground" role="status">No shop was found for this MU-CODE.</p>
          )
        ) : locationIntent.text.trim().length >= 2 ? null : locationIntent.text.trim().length === 1 ? (
          <p className="text-sm text-muted-foreground" role="status">Type at least 2 characters to search for a shop.</p>
        ) : (
          <ShopDirectoryResults
            shops={discoveryShops}
            location={locationIntent.location}
            loading={discoveryQuery.isLoading}
            error={discoveryQuery.isError}
            onRetry={() => void discoveryQuery.refetch()}
            onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
          />
        )
      ) : lovedOnly ? (
        <LovedShelf
          scope={lovedScope}
          onOpen={(id) => navigate({ name: 'listing', id })}
          onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
          onAdd={addToBasket}
          onBrowse={() => setLovedOnly(false)}
        />
      ) : codeQuery !== '' ? (
        codeLookup.isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">
            {copy.browse.codeFinding(codeQuery)}
          </p>
        ) : codeLookup.isError ? (
          <p
            role="status"
            className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20"
          >
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {codeLookup.error instanceof Error
                ? codeLookup.error.message
                : copy.browse.codeError}
            </span>
          </p>
        ) : codeShop ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground" role="status">
              {copy.browse.codeShopLabel(codeQuery)}
            </p>
            <ShopCodeCard shop={codeShop} onOpen={() => navigate({ name: 'shop', id: codeShop.id })} />
          </div>
        ) : null
      ) : isLoading ? (
        <ListingGridSkeleton />
      ) : isError ? (
        <div data-testid="browse-error-state">
          <ErrorState
            message={error instanceof Error ? error.message : 'Could not load listings'}
            onRetry={() => refetch()}
          />
        </div>
      ) : data && data.items.length === 0 ? (
        <>
          {showDiscoverySections ? <ExploreStandaloneShowroomsSection showrooms={discoveryQuery.data?.showrooms ?? []} /> : null}
          <div data-testid="browse-empty-state">
            <EmptyState
              title={searchIntent.text && filters.type !== 'REQUEST' ? 'Nobody’s selling this yet.' : activeFilterCount > 0 || filters.q ? copy.browse.emptyFilteredTitle : copy.browse.emptyTitle}
              description={
                searchIntent.text && filters.type !== 'REQUEST'
                  ? 'Tell Mudaala sellers what you need. Post a request so they can find you.'
                  : activeFilterCount > 0 || filters.q ? copy.browse.emptyFilteredSub : copy.browse.emptySub
              }
              action={
                searchIntent.text && filters.type !== 'REQUEST' ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={() => navigate({ name: 'publish', id: `request:${searchIntent.text.slice(0, 120)}` })}>Ask for it</Button>
                    {activeFilterCount > 0 ? <Button variant="outline" onClick={resetFilters}>{copy.browse.clearSearchFilters}</Button> : null}
                  </div>
                ) : activeFilterCount > 0 || filters.q ? (
                  <Button variant="outline" onClick={resetFilters}>
                    {copy.browse.clearSearchFilters}
                  </Button>
                ) : (
                  <Button onClick={() => navigate({ name: 'publish' })}>{copy.common.postAnAd}</Button>
                )
              }
            />
          </div>
        </>
      ) : data ? (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_240px] lg:items-start lg:gap-4">
          <div className={isFetching ? (showDiscoverySections ? 'space-y-7 opacity-60 transition-opacity' : 'space-y-3 opacity-60 transition-opacity') : showDiscoverySections ? 'space-y-7' : 'space-y-3'}>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
                  {filters.q.trim() || activeFilterCount > 0 ? 'Search results' : 'Discover near you'}
                </h1>
                {showDiscoverySections ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Find products, meet local shops and explore what's available around you.
                  </p>
                ) : null}
              </div>
              <p className="shrink-0 text-xs text-muted-foreground" role="status">
                {copy.browse.resultsFound(data.total, data.pageCount > 1 ? { page: data.page, pageCount: data.pageCount } : undefined)}
              </p>
            </div>
            {showDiscoverySections ? (
              <>
                {spotlight.length ? (
                  <HomeProductHero
                    listings={spotlight}
                    explorationListingId={buyerRecommendationsQuery.data?.exploration.listingId ?? null}
                    explorationVariant={buyerRecommendationsQuery.data?.exploration.variant ?? 'control'}
                    onOpen={(id) => navigate({ name: 'listing', id })}
                  />
                ) : null}
                <ExploreStandaloneShowroomsSection showrooms={discoveryQuery.data?.showrooms ?? []} />
                <ExploreMerchantVideosSection videos={mediaDiscoveryQuery.data?.videos ?? []} loading={mediaDiscoveryQuery.isLoading} />
                {buyerRecommendationsQuery.data && gridItems.length ? (
                  <section className="min-w-0 space-y-3" aria-labelledby="buyer-recommendations-heading">
                    <div className="flex min-w-0 items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h2 id="buyer-recommendations-heading" className="text-base font-semibold tracking-tight">
                          {buyerRecommendationsQuery.data.personalized ? 'Picked for you' : 'Fresh picks'}
                        </h2>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {buyerRecommendationsQuery.data.personalized
                            ? 'Your category choices and, when signed in, saved products and followed shops help shape these suggestions.'
                            : nearOn
                              ? 'A fresh mix ordered with your shared location in mind.'
                              : 'Fresh products with a fair mix of shops. You can browse without an account.'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 shrink-0 px-2 text-[11px]"
                        onClick={() => setPersonalizedDiscoveryEnabled((value) => !value)}
                      >
                        {personalizedDiscoveryEnabled ? 'General picks' : 'Use my interests'}
                      </Button>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
                      {gridItems.map((listing, index) => {
                        return (
                          <ListingBlock
                            key={listing.id}
                            listing={listing}
                            onOpen={(id) => navigate({ name: 'listing', id })}
                            onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
                            onAdd={addToBasket}
                            impressionSurface="recommendations"
                            impressionPosition={index}
                            recommendationReason={buyerRecommendationsQuery.data.reasons[listing.id]}
                          />
                        )
                      })}
                    </div>
                  </section>
                ) : buyerRecommendationsQuery.isLoading ? (
                  <section aria-label="Finding products for you" className="space-y-3">
                    <div className="h-5 w-32 animate-pulse rounded bg-muted/60" />
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {[0, 1, 2, 3].map((item) => <div key={item} className="aspect-[4/3] animate-pulse rounded-md bg-muted/40" />)}
                    </div>
                  </section>
                ) : null}
                <RecentlyAddedShelf
                  county={recentCounty}
                  onCountyChange={setRecentCounty}
                  onSeeAll={() => navigate({ name: 'recently-added', id: recentCounty || undefined })}
                  onOpen={(id) => navigate({ name: 'listing', id })}
                  onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
                  onAdd={addToBasket}
                  excludedListingIds={homeShelfExcludedIds}
                  onVisibleIdsChange={reportRecentShelfIds}
                />
                <DailyDropShelf
                  onOpen={(id) => navigate({ name: 'listing', id })}
                  onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
                  onAdd={addToBasket}
                  excludedListingIds={dailyDropExcludedIds}
                  exclusionsReady={recentShelfState.ready}
                />
                {marketplaceCategoryGroups.map((group, index) => renderCategoryShelf(group, index))}
              </>
            ) : (
              renderListingGrid(data.items, true)
            )}

            {data.pageCount > 1 ? (
              <Pagination page={data.page} pageCount={data.pageCount} onPage={(p) => setFilters({ page: p })} />
            ) : null}
          </div>

          <FeaturedShopPanel items={data.items} />
        </div>
      ) : null}
    </div>
  )
}

type BuyerRecommendationsResponse = {
  hero: ListingsPage['items'][number] | null
  items: ListingsPage['items']
  reasons: Record<string, string>
  personalized: boolean
  hasPersonalSignals: boolean
  policyVersion: string
  exploration: {
    enabled: boolean
    variant: 'control' | 'explore'
    listingId: string | null
    slot: number | null
    policyVersion: string
  }
}

type MediaDiscoveryResponse = {
  videos: Array<{ id: string; kind: 'IMAGE' | 'VIDEO'; canonicalUrl: string | null; caption: string | null; durationSeconds: number | null; createdAt: string; shop: { id: string; name: string; photoUrl: string | null; area: string | null; county: string | null } }>
}

type ShopDiscoveryResponse = {
  shops: Array<{
    id: string
    name: string
    photoUrl: string | null
    category: string | null
    area: string | null
    county: string | null
    showroomItems: ShopPageT['showroomItems']
  }>
  showrooms: Array<{
    slug: string
    title: string
    headline: string | null
    coverPhotoUrl: string | null
    shop: { id: string; name: string; category: string | null; area: string | null; county: string | null }
  }>
}

function ExploreStandaloneShowroomsSection({
  showrooms,
}: {
  showrooms: ShopDiscoveryResponse['showrooms']
}) {
  if (showrooms.length === 0) return null
  return (
    <section className="min-w-0 space-y-3 py-1" aria-labelledby="standalone-showrooms-heading">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="standalone-showrooms-heading" className="text-base font-semibold tracking-tight">Explore showrooms</h2>
          <p className="text-[11px] text-muted-foreground">Independent shop websites, made on Mudaala</p>
        </div>
        <span className="text-xs text-muted-foreground">{showrooms.length} {showrooms.length === 1 ? 'showroom' : 'showrooms'}</span>
      </div>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-slim">
        {showrooms.map((showroom) => (
          <a
            key={showroom.slug}
            href={`/showroom/${showroom.slug}`}
            className="press w-56 shrink-0 overflow-hidden rounded-lg border bg-card text-left hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={`Visit ${showroom.shop.name}'s ${showroom.title} showroom`}
          >
            {showroom.coverPhotoUrl ? (
              <img src={showroom.coverPhotoUrl} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
            ) : (
              <span className="flex aspect-[16/10] w-full items-center justify-center bg-secondary text-primary">
                <Store className="size-7" aria-hidden />
              </span>
            )}
            <span className="block space-y-1 p-3">
              <span className="block truncate text-sm font-semibold">{showroom.headline?.trim() || showroom.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{showroom.shop.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{[showroom.shop.area, showroom.shop.county].filter(Boolean).join(', ') || shopCategoryLabel(showroom.shop.category)}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}

const EXPLORE_SHOP_SAMPLE_SIZE = 4

function ExploreShopsSection({
  shops,
  loading,
  onOpenShop,
}: {
  shops: ShopDiscoveryResponse['shops']
  loading: boolean
  onOpenShop: (shopId: string) => void
}) {
  const shuffleSeed = getShopShuffleSeed()
  const groups = groupShopsByCategory(shops).map((group) => ({
    ...group,
    sample: sampleShops(group.shops, EXPLORE_SHOP_SAMPLE_SIZE, shuffleSeed),
  }))
  if (groups.length === 0 && !loading) return null
  return (
    <div className="space-y-4" aria-label="Shop discovery by business category">
      {groups.map((group) => (
        <section key={group.key} className="min-w-0 space-y-2.5" aria-labelledby={`explore-shops-${group.key}`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id={`explore-shops-${group.key}`} className="text-sm font-semibold">{group.label}</h3>
            <span className="shrink-0 text-xs text-muted-foreground">{group.shops.length} {group.shops.length === 1 ? 'shop' : 'shops'}</span>
          </div>
          <div className="grid min-w-0 grid-cols-4 gap-x-1.5 gap-y-2 sm:grid-cols-6 lg:grid-cols-8" role="list" aria-label={`${group.label} shops on Mudaala`}>
            {group.sample.map((shop) => (
              <div key={shop.id} role="listitem" className="w-full min-w-0">
                <ShopBlock shop={shop} onOpenShop={onOpenShop} fallbackLabel={group.label} />
              </div>
            ))}
          </div>
        </section>
      ))}
      {groups.length === 0 && loading ? (
        <div className="grid grid-cols-4 gap-x-1.5 gap-y-2 sm:grid-cols-6 lg:grid-cols-8" aria-label="Loading shop categories" aria-busy="true">
          {[0, 1, 2, 3].map((key) => <span key={key} className="aspect-[5/4] animate-pulse rounded-xl border bg-muted/40" />)}
        </div>
      ) : null}
    </div>
  )
}

function ExploreShowroomsSection({
  shops,
  onOpenShop,
}: {
  shops: ShopDiscoveryResponse['shops']
  onOpenShop: (shopId: string) => void
}) {
  const entries = shops.flatMap((shop) =>
    shop.showroomItems.slice(0, 2).map((item) => ({ shop, item })),
  ).slice(0, 8)
  if (entries.length === 0) return null

  return (
    <section className="min-w-0 space-y-3 py-1" aria-labelledby="explore-showrooms-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="explore-showrooms-heading" className="text-base font-semibold tracking-tight">Shop highlights</h2>
        <span className="text-xs text-muted-foreground">More from local shops</span>
      </div>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-slim">
        {entries.map(({ shop, item }) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="press w-40 shrink-0 overflow-hidden rounded-lg border bg-card text-left hover:border-primary/40"
            aria-label={`View ${item.title} in ${shop.name}'s showroom`}
          >
            {item.photoUrl ? (
              <img src={item.photoUrl} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <span className="flex aspect-[4/3] w-full items-center justify-center bg-secondary text-primary">
                <Store className="size-7" aria-hidden />
              </span>
            )}
            <span className="block space-y-1 p-2.5">
              <span className="block truncate text-xs font-semibold">{item.title}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{shop.name}</span>
              <span className="block text-xs font-semibold text-primary">
                {item.price === null ? 'Ask for price' : `UGX ${Math.round(item.price).toLocaleString('en-UG')}`}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

// Shop names are searched independently from product listings. This means a
// customer can reach a known shop even when its current catalogue is empty or
// its listing titles do not contain the shop's name.
function ShopNameSearchResults({ query, onOpenShop, focusSearch = false }: { query: string; onOpenShop: (shopId: string) => void; focusSearch?: boolean }) {
  const q = query.trim()
  const search = useQuery({
    queryKey: ['shop-name-search', q.toLocaleLowerCase()],
    enabled: q.length >= 2,
    staleTime: 30_000,
    retry: false,
    queryFn: () => apiGet<ShopNameSearchResponse>(`/api/shops/search?q=${encodeURIComponent(q)}`),
  })
  if (q.length < 2) return null

  if (search.isError) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {focusSearch ? 'Shop-name search is temporarily unavailable.' : 'Shop-name search is temporarily unavailable; product results are still shown.'}
        <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => void search.refetch()}>
          Try again
        </button>
      </p>
    )
  }

  if (search.isLoading || !search.data) {
    return focusSearch ? <p className="text-sm text-muted-foreground" role="status">Searching shop names…</p> : null
  }
  if (search.data.shops.length === 0) {
    return <p className="text-xs text-muted-foreground" role="status">
      {focusSearch ? `No shop names matched “${q}”. Try another spelling or search by MU-CODE.` : `No shop names matched “${q}”. Product matches, if any, appear below.`}
    </p>
  }

  return (
    <section className="space-y-2" aria-label="Shops matching your search">
      <h2 className="text-sm font-semibold text-foreground">Shops matching “{q}”</h2>
      <div className="divide-y rounded-lg border bg-card">
        {search.data.shops.map((shop) => (
          <button
            key={shop.id}
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="press flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            aria-label={`Open shop ${shop.name}`}
          >
            {shop.photoUrl ? (
              <img src={shop.photoUrl} alt="" loading="lazy" className="size-11 shrink-0 rounded-md border object-cover" />
            ) : (
              <span className="flex size-11 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground">
                <Store className="size-5" aria-hidden />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{shop.name}</span>
              {shop.area || shop.county ? (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{[shop.area, shop.county].filter(Boolean).join(', ')}</span>
              ) : (
                <span className="mt-0.5 block text-xs text-muted-foreground">Shop on Mudaala</span>
              )}
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ))}
      </div>
    </section>
  )
}

// The featured-shop rail rotates through distinct shops represented in the
// current public results. A shared 30-minute bucket makes the choice stable
// during a window and predictable across refreshes, without user-level tracking.
function subscribeToFeaturedShopRotation(onStoreChange: () => void) {
  const timer = window.setInterval(onStoreChange, 60_000)
  return () => window.clearInterval(timer)
}

function FeaturedShopPanel({ items }: { items: ListingsPage['items'] }) {
  const { navigate } = useAppStore()
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => '')
  const rotationBucket = useSyncExternalStore(subscribeToFeaturedShopRotation, () => Math.floor(Date.now() / FEATURED_SHOP_ROTATION_INTERVAL_MS), () => 0)
  const eligibleShopIds = useMemo(() => eligibleFeaturedShopIds(items), [items])
  const shopId = chooseFeaturedShopId(eligibleShopIds, rotationBucket)
  const shopQuery = useQuery({
    queryKey: ['featured-shop', shopId],
    enabled: Boolean(shopId),
    staleTime: 60_000,
    retry: 1,
    queryFn: () => apiGet<ShopPageT>(`/api/shops/${shopId}`),
  })
  const shop = shopQuery.data?.shop ?? null
  const adQuery = useQuery({
    queryKey: ['desktop-right-rail-ad'],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => apiGet<{ ad: null | { campaignId: string; creativeId: string; headline: string | null; body: string | null; imageUrl: string; altText: string } }>('/api/ads/desktop-right-rail'),
  })
  const sponsoredAd = adQuery.data?.ad ?? null
  const shopUrl = useMemo(() => (origin && shop ? `${origin}/#/shop/${shop.id}` : ''), [origin, shop])
  const sideProducts = items.filter((item) => item.type === 'OFFER').slice(0, 4)
  if (!shop && !shopQuery.isLoading && sideProducts.length === 0 && !sponsoredAd && !adQuery.isLoading) return null

  return (
    <aside className="hidden min-w-0 space-y-3 lg:block" aria-label="Featured shops and sponsored promotions">
      {sponsoredAd ? (
        <section className="overflow-hidden rounded-lg border bg-card" aria-label="Sponsored promotion">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <h2 className="text-xs font-semibold">Sponsored</h2>
            <span className="text-[10px] text-muted-foreground">Promotion</span>
          </div>
          <a href={'/api/ads/' + encodeURIComponent(sponsoredAd.creativeId) + '/click'} target="_blank" rel="sponsored nofollow noopener" className="block hover:bg-secondary/30">
            <img src={sponsoredAd.imageUrl} alt={sponsoredAd.altText} loading="lazy" className="aspect-[4/3] w-full object-cover" />
            <div className="space-y-1.5 p-3">
              {sponsoredAd.headline ? <p className="text-sm font-semibold leading-snug">{sponsoredAd.headline}</p> : null}
              {sponsoredAd.body ? <p className="line-clamp-3 text-xs leading-5 text-muted-foreground">{sponsoredAd.body}</p> : null}
              <span className="inline-block pt-1 text-xs font-semibold text-primary">Learn more →</span>
            </div>
          </a>
        </section>
      ) : null}
      {shop ? (
        <div className="overflow-hidden rounded-lg border bg-card">
          {shop.photoUrl ? <img src={shop.photoUrl} alt="" loading="lazy" className="h-32 w-full object-cover" /> : (
            <PlaceholderTile title={shop.name} label={copy.shop.coverTileAria(shop.name)} className="h-32 w-full" />
          )}
          <div className="p-4">
            <p className="text-xs font-medium text-muted-foreground">{copy.browse.featuredShop}</p>
            <h2 className="mt-1 font-display text-lg font-semibold leading-tight tracking-tight text-primary">{shop.name}</h2>
            {shop.area || shop.county ? <p className="mt-0.5 text-xs text-muted-foreground">{[shop.area, shop.county].filter(Boolean).join(', ')}</p> : null}
            <div className="mt-3 flex items-center gap-3">
              <div className="shrink-0 bg-white p-1.5">{shopUrl ? <QRCode value={shopUrl} size={64} role="img" aria-label={`QR code for ${shop.name}'s shop`} /> : null}</div>
              <div className="min-w-0">
                {shop.shopCode ? <p className="text-sm font-bold tracking-widest text-foreground tabular-nums">{shop.shopCode}</p> : null}
                <p className="text-[11px] leading-snug text-muted-foreground">{copy.browse.featuredCodeHint}</p>
              </div>
            </div>
          </div>
        </div>
      ) : shopQuery.isLoading ? <div className="h-64 animate-pulse rounded-lg border bg-muted/40" role="status" aria-label="Loading featured shop" /> : null}

      {sideProducts.length > 0 ? (
        <section className="overflow-hidden rounded-lg border bg-card" aria-labelledby="nearby-products-heading">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <h2 id="nearby-products-heading" className="text-sm font-semibold">More nearby products</h2>
            <span className="text-[10px] text-muted-foreground">Live listings</span>
          </div>
          <div className="divide-y">
            {sideProducts.map((item) => (
              <button key={item.id} type="button" onClick={() => navigate({ name: 'listing', id: item.id })}
                className="flex w-full min-w-0 items-center gap-2.5 p-2.5 text-left transition-colors hover:bg-secondary/40">
                {item.photos[0] ? <img src={item.photos[0]} alt="" loading="lazy" className="size-14 shrink-0 rounded-md border object-cover" /> : (
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-md border bg-secondary px-1 text-center text-[10px] text-muted-foreground">{categoryLabel(item.category)}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">{item.title}</span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">{item.user?.profile?.businessName || item.user?.name || 'Local seller'}</span>
                  <span className="mt-1 block truncate text-xs font-bold tabular-nums text-primary">{item.price === null ? 'Ask for price' : `UGX ${Math.round(item.price).toLocaleString('en-UG')}`}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </aside>
  )
}

// The Loved shelf - the shortlist, rendered as the same photo-first blocks
// as the feed. Every item is re-fetched from the public API when the shelf
// opens (the heart stores only an id), so what the buyer sees is what is
// really there right now: sold-out items say so instead of pretending.
function LovedShelf({
  scope,
  onOpen,
  onOpenShop,
  onAdd,
  onBrowse,
}: {
  scope: string
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
  // Same shape ListingBlock hands every caller - blocks may come back from
  // the public detail endpoint, but the add contract stays the wide one.
  onAdd: (listing: Listing & { user?: ListingShopOwnerT }) => boolean | void
  onBrowse: () => void
}) {
  const lovedIds = useLovedIds(scope)

  const itemsQuery = useQuery({
    queryKey: ['loved-items', scope, lovedIds.join(',')],
    enabled: lovedIds.length > 0,
    retry: false,
    staleTime: 15_000,
    queryFn: async () => {
      const results = await Promise.all(
        lovedIds.map(async (id) => {
          try {
            const res = await apiGet<{ listing: ListingDetailT }>(`/api/listings/${id}`)
            return res.listing
          } catch (err) {
            // A 404 means the seller deleted it - a heart on a ghost is
            // clutter that also eats a shortlist slot, so it unloves itself.
            if (err instanceof Error && /404|does not exist|removed/i.test(err.message)) {
              // A no-longer-public listing must release its account shortlist
              // slot as well as disappear from this device.
              if (scope !== 'guest') {
                await apiFetch('/api/saved-products', {
                  method: 'DELETE',
                  body: JSON.stringify({ listingId: id }),
                })
                // Guest storage is independent from the signed-in account.
              }
              unlove(id, scope)
              return null
            }
            throw err
          }
        }),
      )
      return results.filter((l): l is ListingDetailT => l !== null)
    },
  })

  if (lovedIds.length === 0 && scope === 'guest') {
    return (
      <EmptyState
        title={copy.browse.lovedEmptyTitle}
        description={copy.browse.lovedEmptySub(false)}
        action={<Button onClick={onBrowse}>{copy.common.browseListings}</Button>}
      />
    )
  }

  if (lovedIds.length > 0 && itemsQuery.isLoading) {
    return <ListingGridSkeleton />
  }

  if (itemsQuery.isError || (lovedIds.length > 0 && !itemsQuery.data)) {
    return <ErrorState message="Could not load your loved items" onRetry={() => itemsQuery.refetch()} />
  }

  const items = itemsQuery.data ?? []

  if (scope !== 'guest') {
    return (
      <BuyerBoards
        items={items}
        onOpen={onOpen}
        onOpenShop={onOpenShop}
        onAdd={onAdd}
      />
    )
  }

  const available = items.filter((l) => l.status === 'ACTIVE')
  const unavailable = items.filter((l) => l.status !== 'ACTIVE')

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" role="status">
        {copy.browse.lovedShelfCount(items.length, scope !== 'guest')}
      </p>

      {available.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          {available.map((listing) => (
            <ListingBlock
              key={listing.id}
              listing={listing}
              onOpen={onOpen}
              onOpenShop={onOpenShop}
              onAdd={onAdd}
            />
          ))}
        </div>
      ) : null}

      {/* Honest shelf: what expired or sold out is said out loud, with the
          one action that fixes it. */}
      {unavailable.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3">
          <p className="flex items-start gap-1.5 text-xs font-medium text-amber-800">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {unavailable.length === 1
              ? copy.browse.lovedUnavailable(1)
              : copy.browse.lovedUnavailable(unavailable.length)}
          </p>
          <ul className="mt-1.5 space-y-1">
            {unavailable.map((listing) => (
              <li key={listing.id} className="flex items-center gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => onOpen(listing.id)}
                  className="min-w-0 flex-1 truncate text-left hover:underline"
                >
                  {listing.title}
                </button>
                <HeartButton listingId={listing.id} title={listing.title} className="size-7 shrink-0 border-0 bg-transparent hover:bg-transparent" />
                <span className="shrink-0 text-xs text-amber-800">{copy.browse.lovedForget}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

// The result of punching a MD code into search - one shop, whole card taps
// through, same affordance as a listing card. The code chip repeats so the
// buyer can confirm the number they typed matches the shop they got.
function ShopCodeCard({ shop, onOpen }: { shop: ShopLookupResponse['shop']; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-accent/40"
      aria-label={`Open shop: ${shop.name}`}
    >
      {shop.photoUrl ? (
        <img src={shop.photoUrl} alt="" className="size-14 shrink-0 rounded-lg border object-cover" />
      ) : (
        <span className="flex size-14 shrink-0 items-center justify-center rounded-lg border bg-accent text-xl font-bold text-accent-foreground">
          {shop.name.charAt(0).toUpperCase()}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{shop.name}</span>
        <span className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          {[shop.area, shop.county].filter(Boolean).join(', ') || 'Shop on Mudaala'}
        </span>
        <span className="mt-1.5 inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary ring-1 ring-inset ring-primary/20">
          <Hash className="size-3" aria-hidden /> <span className="tracking-wide tabular-nums">{shop.shopCode}</span>
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

function Pagination({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (p: number) => void }) {
  return (
    <nav className="flex items-center justify-center gap-2 pt-2" aria-label="Pagination">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="size-4" aria-hidden /> {copy.common.prev}
      </Button>
      <span className="px-2 text-sm text-muted-foreground tabular-nums">
        {page} / {pageCount}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        {copy.common.next} <ChevronRight className="size-4" aria-hidden />
      </Button>
    </nav>
  )
}

function FilterDialog({
  open,
  onOpenChange,
  onCategorySelected,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCategorySelected: (category: string) => void
}) {
  const { filters, setFilters } = useAppStore()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.browse.filterHeading}</DialogTitle>
          <DialogDescription>{copy.browse.filterSub}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{copy.browse.type}</Label>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Listing type">
              {(['any', 'OFFER', 'REQUEST'] as const).map((t) => (
                <Button
                  key={t}
                  type="button"
                  variant={filters.type === t ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setFilters({ type: t })}
                  aria-pressed={filters.type === t}
                >
                  {t === 'any' ? copy.common.all : t}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="f-category">{copy.browse.category}</Label>
            <Select value={filters.category} onValueChange={(v) => {
              setFilters({ category: v })
              if (v !== 'any') onCategorySelected(v)
            }}>
              <SelectTrigger id="f-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="any">{copy.common.anyCategory}</SelectItem>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c.key} value={c.key}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="f-county">{copy.browse.district}</Label>
            <Select value={filters.county} onValueChange={(v) => setFilters({ county: v })}>
              <SelectTrigger id="f-county">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="any">{copy.common.anyDistrict}</SelectItem>
                {COUNTIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="f-min">{copy.browse.minPrice}</Label>
              <Input
                id="f-min"
                type="number"
                inputMode="numeric"
                min={0}
                value={filters.minPrice}
                onChange={(e) => setFilters({ minPrice: e.target.value })}
                placeholder="Any"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-max">{copy.browse.maxPrice}</Label>
              <Input
                id="f-max"
                type="number"
                inputMode="numeric"
                min={0}
                value={filters.maxPrice}
                onChange={(e) => setFilters({ maxPrice: e.target.value })}
                placeholder="Any"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="f-unit">{copy.browse.priceUnit}</Label>
            <Select value={filters.unit} onValueChange={(v) => setFilters({ unit: v })}>
              <SelectTrigger id="f-unit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">{copy.common.anyUnit}</SelectItem>
                {UNITS.map((u) => (
                  <SelectItem key={u.key} value={u.key}>
                    per {u.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setFilters({ ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort })
            }}
          >
            {copy.browse.reset}
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {copy.browse.showResults}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SaveSearchButton() {
  const { filters } = useAppStore()
  const { user } = useSession()
  const setAuthOpen = useAppStore((s) => s.setAuthOpen)
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  function openDialog() {
    if (!user) {
      setAuthOpen(true)
      return
    }
    // Suggest an honest, readable name from current filters.
    const bits: string[] = []
    if (filters.type !== 'any') bits.push(filters.type === 'OFFER' ? 'Offers' : 'Requests')
    if (filters.category !== 'any') bits.push(CATEGORIES.find((c) => c.key === filters.category)?.label ?? filters.category)
    if (filters.county !== 'any') bits.push(filters.county)
    if (filters.q) bits.push(`"${filters.q}"`)
    setName(bits.join(' · ') || 'Everything')
    setOpen(true)
  }

  async function save() {
    if (!name.trim()) return
    setBusy(true)
    try {
      await apiPost('/api/saved-searches', {
        name: name.trim(),
        query: {
          q: filters.q || undefined,
          type: filters.type !== 'any' ? filters.type : undefined,
          category: filters.category !== 'any' ? filters.category : undefined,
          county: filters.county !== 'any' ? filters.county : undefined,
          unit: filters.unit !== 'any' ? filters.unit : undefined,
          minPrice: filters.minPrice !== '' ? Number(filters.minPrice) : undefined,
          maxPrice: filters.maxPrice !== '' ? Number(filters.maxPrice) : undefined,
        },
      })
      await queryClient.invalidateQueries({ queryKey: ['saved-searches'] })
      toast({ title: 'Search saved', description: 'You will get alerts when new listings match.' })
      setOpen(false)
    } catch (err) {
      toast({ title: 'Could not save search', description: err instanceof Error ? err.message : undefined, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={openDialog} aria-label={copy.browse.saveSearch}>
        <Bookmark className="size-3.5" aria-hidden /> <span className="hidden sm:inline">{copy.browse.saveSearch}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{copy.browse.saveSearch}</DialogTitle>
            <DialogDescription>We will alert you when new listings match these filters.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ss-name">Search name</Label>
            <Input id="ss-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </div>
          <DialogFooter>
            <Button type="button" onClick={save} disabled={busy || !name.trim()}>
              {busy ? 'Saving…' : copy.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-6 text-center">
      <p className="text-sm font-medium">{message}</p>
      <p className="mt-1 text-sm text-muted-foreground">Try again in a moment. If the problem continues, the service may be having trouble.</p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        Still having trouble? <a href="/contact" className="font-semibold text-primary underline underline-offset-4 hover:no-underline">Get help from Mudaala</a>.
      </p>
    </div>
  )
}


function ExploreMerchantVideosSection({
  videos,
  loading,
}: {
  videos: MediaDiscoveryResponse['videos']
  loading: boolean
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [playbackUrl, setPlaybackUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function play(id: string) {
    setActiveId(id)
    setPlaybackUrl('')
    setError('')
    setBusy(true)
    try {
      const result = await apiGet<{ iframeUrl: string }>('/api/media/' + encodeURIComponent(id) + '/playback')
      setPlaybackUrl(result.iframeUrl)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This video is not available right now.')
    } finally {
      setBusy(false)
    }
  }

  if (!loading && videos.length === 0) return null
  return (
    <section className="min-w-0 space-y-3 py-1" aria-labelledby="merchant-videos-heading">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="merchant-videos-heading" className="text-base font-semibold tracking-tight">From local shops</h2>
          <p className="text-[11px] text-muted-foreground">Short videos shared by verified merchants</p>
        </div>
        <span className="text-xs text-muted-foreground">{videos.length ? videos.length + ' videos' : 'Loading'}</span>
      </div>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-slim">
        {videos.map((video) => (
          <article key={video.id} className="w-60 shrink-0 overflow-hidden rounded-lg border bg-card">
            {video.kind === 'IMAGE' && video.canonicalUrl ? (
              <img src={video.canonicalUrl} alt={video.caption || 'Merchant shared photo'} loading="lazy" className="aspect-video w-full object-cover" />
            ) : activeId === video.id && playbackUrl ? (
              <iframe src={playbackUrl} title={video.caption || video.shop.name + ' video'} className="aspect-video w-full" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;" allowFullScreen loading="lazy" />
            ) : (
              <button type="button" onClick={() => void play(video.id)} className="flex aspect-video w-full items-center justify-center bg-[#e9e3d7] text-[#315b3b]" aria-label={'Play video from ' + video.shop.name}>
                <span className="flex size-12 items-center justify-center rounded-full border border-current/30 bg-white/70"><Play className="ml-0.5 size-4 fill-current" aria-hidden /></span>
              </button>
            )}
            <div className="space-y-1.5 p-3">
              <p className="line-clamp-2 min-h-9 text-xs font-medium">{video.caption || 'A look inside the shop'}</p>
              <p className="truncate text-[11px] text-muted-foreground">{video.shop.name} · {[video.shop.area, video.shop.county].filter(Boolean).join(', ') || 'Local shop'}</p>
              {activeId === video.id && busy ? <p role="status" className="text-[11px] text-muted-foreground">Preparing video…</p> : null}
              {activeId === video.id && error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}
              {video.kind === 'VIDEO' ? <button type="button" onClick={() => void play(video.id)} className="text-[11px] font-semibold text-primary hover:underline">Play video</button> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
