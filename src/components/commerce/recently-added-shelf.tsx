'use client'

import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiGet, type RecentListingsResponse } from '@/lib/client'
import { ListingBlock } from './listing-card'
import { RecentLocationSelect } from './recent-location-select'

export function RecentlyAddedShelf({
  county,
  onCountyChange,
  onSeeAll,
  onOpen,
  onOpenShop,
  onAdd,
  excludedListingIds = [],
  onVisibleIdsChange,
}: {
  county: string
  onCountyChange: (county: string) => void
  onSeeAll: () => void
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
  onAdd: (listing: RecentListingsResponse['items'][number]) => boolean | void
  excludedListingIds?: readonly string[]
  onVisibleIdsChange?: (ids: string[], ready: boolean) => void
}) {
  const query = useQuery({
    queryKey: ['recent-listings-shelf', county],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '12' })
      if (county) params.set('county', county)
      return apiGet<RecentListingsResponse>(`/api/listings/recent?${params.toString()}`)
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })
  const excluded = useMemo(() => new Set(excludedListingIds), [excludedListingIds])
  const visibleItems = useMemo(
    () => (query.data?.items ?? []).filter((listing) => !excluded.has(listing.id)),
    [query.data?.items, excluded],
  )
  useEffect(() => {
    onVisibleIdsChange?.(visibleItems.map((listing) => listing.id), query.isSuccess || query.isError)
  }, [visibleItems, query.isSuccess, query.isError, onVisibleIdsChange])

  if (query.data && query.data.items.length > 0 && visibleItems.length === 0) return null

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="recently-added-shelf-heading">
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="recently-added-shelf-heading" className="text-base font-semibold tracking-tight">Just added on Mudaala</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {county ? `Offers published in the last 7 days in ${county} first, then across Uganda` : 'Offers published in the last 7 days across Uganda'}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2 text-xs" onClick={onSeeAll}>
          See all <ChevronRight className="size-3.5" aria-hidden />
        </Button>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <RecentLocationSelect county={county} onChange={onCountyChange} />
        {visibleItems.length ? (
          <span className="text-[11px] text-muted-foreground">{visibleItems.length} recent {visibleItems.length === 1 ? 'offer' : 'offers'}</span>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="-mx-1 flex gap-3 overflow-x-auto overflow-y-hidden px-1 pb-1 scrollbar-slim" aria-label="Loading recently added products">
          {[0, 1, 2].map((item) => <div key={item} className="h-56 w-56 shrink-0 animate-pulse rounded-lg border bg-secondary/50" />)}
        </div>
      ) : query.isError ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-3 text-xs text-muted-foreground">
          <span>Recently added products are temporarily unavailable.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>Retry</Button>
        </div>
      ) : visibleItems.length ? (
        <div className="-mx-1 flex min-w-0 gap-3 overflow-x-auto px-1 pb-2 scrollbar-slim">
          {visibleItems.map((listing, index) => (
            <div key={listing.id} className="w-[min(78vw,15rem)] shrink-0">
              <ListingBlock
                listing={listing}
                showPublishedAt
                onOpen={onOpen}
                onOpenShop={onOpenShop}
                onAdd={onAdd}
                impressionSurface="home"
                impressionPosition={index}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-4 text-xs text-muted-foreground">
          {county ? `No new offers in ${county} yet. Choose another district or view all Uganda.` : 'New offers will appear here as shops publish products.'}
        </p>
      )}
    </section>
  )
}
