'use client'

import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { apiGet, type ListingsPage } from '@/lib/client'
import { ListingBlock } from './listing-card'

export function LocalProductsShelf({
  county,
  onOpen,
  onOpenShop,
  onAdd,
}: {
  county: string
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
  onAdd: (listing: ListingsPage['items'][number]) => boolean | void
}) {
  const query = useQuery({
    queryKey: ['local-products-shelf', county],
    queryFn: () => {
      const params = new URLSearchParams({ county, pageSize: '8', sort: 'discovery' })
      return apiGet<ListingsPage>(`/api/listings?${params.toString()}`)
    },
    enabled: Boolean(county),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })

  if (!county) return null

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="local-products-heading">
      <div className="flex min-w-0 items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="local-products-heading" className="text-base font-semibold tracking-tight">Products around {county}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Listed in {county}. Products from elsewhere in Uganda remain available below.</p>
        </div>
        {query.data?.total ? (
          <span className="shrink-0 text-[11px] text-muted-foreground">{query.data.total.toLocaleString('en-UG')} found</span>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="-mx-1 flex gap-3 overflow-x-auto overflow-y-hidden px-1 pb-1 scrollbar-slim" aria-label={`Loading products in ${county}`}>
          {[0, 1, 2].map((item) => <div key={item} className="h-56 w-56 shrink-0 animate-pulse rounded-lg border bg-secondary/50" />)}
        </div>
      ) : query.isError ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-3 text-xs text-muted-foreground">
          <span>Local products are temporarily unavailable.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>Retry</Button>
        </div>
      ) : query.data?.items.length ? (
        <div className="-mx-1 flex min-w-0 gap-3 overflow-x-auto px-1 pb-2 scrollbar-slim">
          {query.data.items.map((listing) => (
            <div key={listing.id} className="w-[min(78vw,15rem)] shrink-0">
              <ListingBlock
                listing={listing}
                onOpen={onOpen}
                onOpenShop={onOpenShop}
                onAdd={onAdd}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-4 text-xs text-muted-foreground">
          No products are listed in {county} yet. You can still explore all of Uganda below.
        </p>
      )}
    </section>
  )
}
