'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiGet, type RecentListingsResponse } from '@/lib/client'
import { ListingBlock } from './listing-card'

type DailyDropResponse = {
  dayKey: string
  items: RecentListingsResponse['items']
}

/**
 * A small public shelf selected once per Kampala calendar day.
 * No account-specific preferences, location, search terms or session data
 * enter the request or its shared cache key.
 */
export function DailyDropShelf({
  onOpen,
  onOpenShop,
  onAdd,
  excludedListingIds = [],
  exclusionsReady = true,
}: {
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
  onAdd: (listing: RecentListingsResponse['items'][number]) => boolean | void
  excludedListingIds?: readonly string[]
  exclusionsReady?: boolean
}) {
  const query = useQuery({
    queryKey: ['daily-drop'],
    queryFn: () => apiGet<DailyDropResponse>('/api/listings/daily-drop'),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })
  const excluded = useMemo(() => new Set(excludedListingIds), [excludedListingIds])
  const visibleItems = useMemo(
    () => (query.data?.items ?? []).filter((listing) => !excluded.has(listing.id)),
    [query.data?.items, excluded],
  )

  if (query.isLoading || !exclusionsReady) {
    return (
      <section className="space-y-3" aria-label="Loading Daily Drop" aria-busy="true">
        <div className="space-y-1">
          <div className="h-5 w-28 animate-pulse rounded bg-muted" />
          <div className="h-3 w-48 animate-pulse rounded bg-muted" />
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6">
          {[0, 1, 2].map((item) => (
            <div key={item} className="space-y-2">
              <div className="aspect-[4/3] animate-pulse rounded-md bg-muted" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
              <div className="h-3 w-2/5 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      </section>
    )
  }

  // A sparse market should not be padded with old or unrelated inventory.
  if (query.isError || !visibleItems.length) return null

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="daily-drop-heading" data-testid="daily-drop-shelf">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="daily-drop-heading" className="text-base font-semibold tracking-tight">Daily Drop</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Fresh offers from different local shops.</p>
        </div>
        <span className="shrink-0 text-[11px] text-muted-foreground">Today</span>
      </div>
      <div
        data-testid="daily-drop-grid"
        className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4"
      >
        {visibleItems.map((listing, index) => (
          <ListingBlock
            key={listing.id}
            listing={listing}
            onOpen={onOpen}
            onOpenShop={onOpenShop}
            onAdd={onAdd}
            impressionSurface="daily-drop"
            impressionPosition={index}
          />
        ))}
      </div>
    </section>
  )
}
