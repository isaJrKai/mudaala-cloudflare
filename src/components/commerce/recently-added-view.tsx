'use client'

import { useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiGet, type RecentListingsResponse } from '@/lib/client'
import { useAppStore } from '@/lib/store'
import { useAddToBasket } from './basket-hooks'
import { ListingBlock } from './listing-card'
import { ListingGridSkeleton } from './skeletons'
import { EmptyState } from './empty-state'
import { RecentLocationSelect } from './recent-location-select'

const RECENT_PAGE_SIZE = 24

export function RecentlyAddedView({ county: initialCounty }: { county?: string }) {
  const navigate = useAppStore((state) => state.navigate)
  const county = initialCounty ?? ''
  const addToBasket = useAddToBasket()

  const query = useInfiniteQuery({
    queryKey: ['recent-listings-page', county],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(RECENT_PAGE_SIZE) })
      if (county) params.set('county', county)
      if (pageParam) params.set('cursor', pageParam)
      return apiGet<RecentListingsResponse>(`/api/listings/recent?${params.toString()}`)
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 60_000,
    retry: 1,
  })

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  )

  function changeCounty(nextCounty: string) {
    navigate({ name: 'recently-added', id: nextCounty || undefined })
  }

  return (
    <div className="min-w-0 space-y-5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-2 h-8 gap-1.5 px-2 text-muted-foreground"
        onClick={() => navigate({ name: 'browse' })}
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to Browse
      </Button>

      <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Fresh from the market</p>
          <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">Recently added</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            {county
              ? `Offers published in the last 7 days in ${county} appear first, followed by the rest of Uganda.`
              : 'Browse offers originally published in the last 7 days across Uganda.'}
          </p>
        </div>
        <RecentLocationSelect county={county} onChange={changeCounty} />
      </header>

      {query.isLoading ? (
        <ListingGridSkeleton />
      ) : query.isError ? (
        <div className="space-y-3 rounded-lg border p-4">
          <p className="text-sm text-muted-foreground">We could not load recently added products.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => query.refetch()}>Try again</Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No recent offers yet"
          description={county
            ? `There are no newly published offers in ${county} or elsewhere in the current feed. Try All Uganda or another district.`
            : 'Newly published products will appear here as shops add them.'}
          action={<Button variant="outline" onClick={() => navigate({ name: 'browse' })}>Explore all products</Button>}
        />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 border-b pb-2">
            <p className="text-xs text-muted-foreground">
              {items.length} {items.length === 1 ? 'offer loaded' : 'offers loaded'}
            </p>
            <p className="text-[11px] text-muted-foreground">Ordered by original publish time</p>
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
            {items.map((listing, index) => (
              <ListingBlock
                key={listing.id}
                listing={listing}
                showPublishedAt
                onOpen={(id) => navigate({ name: 'listing', id })}
                onOpenShop={(shopId) => navigate({ name: 'shop', id: shopId })}
                onAdd={addToBasket}
                impressionSurface="browse"
                impressionPosition={index}
              />
            ))}
          </div>
          {query.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
                className="min-w-40 gap-2"
              >
                {query.isFetchingNextPage ? 'Loading more…' : 'Load more'}
                <ChevronDown className="size-4" aria-hidden />
              </Button>
            </div>
          ) : (
            <p className="py-3 text-center text-xs text-muted-foreground">You’re all caught up with newly published offers.</p>
          )}
        </>
      )}
    </div>
  )
}
