'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Pencil, CheckCircle2, RotateCcw, Archive, Trash2, Camera } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { apiGet, apiPost, apiPatch, apiDelete } from '@/lib/client'
import type { Listing } from '@/lib/client'
import { REFRESH_COOLDOWN_HOURS, LISTING_ACTIVE_DAYS } from '@/lib/constants'
import { expiryLabel, formatPrice, timeAgo } from '@/lib/format'
import { unitLabel } from '@/lib/constants'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { cn } from '@/lib/utils'
import { copy } from '@/lib/copy'
import { ListingListSkeleton } from './skeletons'
import { EmptyState } from './empty-state'
import { ErrorState } from './listings-browse'
import { useState } from 'react'
import { ProductCollectionsManager } from './product-collections-manager'

// The owner's control panel for each listing: refresh, edit, fulfil, repost, delete.
export function MyListings() {
  const { user, isLoading: sessionLoading } = useSession()
  const { navigate } = useAppStore()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [deleteTarget, setDeleteTarget] = useState<Listing | null>(null)
  // Which row is running which action, so one seller's Refresh never greys
  // out the buttons on every OTHER listing (the old shared isPending did
  // exactly that). Same-row buttons pause together - one listing shouldn't
  // race two status changes against itself.
  const [activeAction, setActiveAction] = useState<{ id: string; key: string } | null>(null)
  // The expiry label of the just-refreshed listing flashes green (remounted
  // via key so the CSS animation replays on every refresh).
  const [expiryFlash, setExpiryFlash] = useState<{ id: string; tick: number } | null>(null)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-listings'],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ listings: Listing[] }>('/api/my/listings'),
  })

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['my-listings'] })
    await queryClient.invalidateQueries({ queryKey: ['listings'] })
  }

  const refreshMutation = useMutation({
    mutationFn: (id: string) => apiPost<{ listing: Listing }>(`/api/listings/${id}/refresh`),
    onMutate: (id: string) => setActiveAction({ id, key: 'refresh' }),
    onSuccess: (_data, id: string) => {
      void invalidate()
      setExpiryFlash({ id, tick: Date.now() })
      toast({ title: copy.mySales.refreshedToast, description: copy.mySales.refreshedToastSub(LISTING_ACTIVE_DAYS) })
    },
    onError: (err: Error) => toast({ title: copy.mySales.couldNotRefresh, description: err.message, variant: 'destructive' }),
    onSettled: () => setActiveAction(null),
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => apiPatch<{ listing: Listing }>(`/api/listings/${id}`, { status }),
    onMutate: ({ id, status }) => setActiveAction({ id, key: `status:${status}` }),
    onSuccess: (_data, vars) => {
      void invalidate()
      toast({ title: vars.status === 'FULFILLED' ? copy.mySales.statusFulfilled : vars.status === 'ACTIVE' ? copy.mySales.statusActive : copy.mySales.statusArchived })
    },
    onError: (err: Error) => toast({ title: copy.mySales.couldNotUpdate, description: err.message, variant: 'destructive' }),
    onSettled: () => setActiveAction(null),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete<{ ok: boolean }>(`/api/listings/${id}`),
    onMutate: (id: string) => setActiveAction({ id, key: 'delete' }),
    onSuccess: () => {
      void invalidate()
      setDeleteTarget(null)
      toast({ title: copy.mySales.deletedToast })
    },
    onError: (err: Error) => toast({ title: copy.mySales.couldNotDelete, description: err.message, variant: 'destructive' }),
    onSettled: () => setActiveAction(null),
  })

  if (sessionLoading) return <ListingListSkeleton count={3} />

  if (!user) {
    return (
      <EmptyState
        title={copy.mySales.signInTitle}
        description={copy.mySales.signInSub}
        action={<Button onClick={() => useAppStore.getState().setAuthOpen(true)}>{copy.nav.signIn}</Button>}
      />
    )
  }

  if (isLoading) return <ListingListSkeleton count={3} />
  if (isError) return <ErrorState message={error instanceof Error ? error.message : 'Could not load your listings'} onRetry={() => refetch()} />

  const listings = data?.listings ?? []
  const activeCount = listings.filter((listing) => listing.status === 'ACTIVE').length
  const inactiveCount = listings.length - activeCount
  const visibleListings = statusFilter === 'ALL' ? listings : listings.filter((listing) => statusFilter === 'ACTIVE' ? listing.status === 'ACTIVE' : listing.status !== 'ACTIVE')
  if (listings.length === 0) {
    return (
      <EmptyState
        title={copy.mySales.emptyTitle}
        description={copy.mySales.emptySub}
        action={<Button className="mudaala-money-cta" onClick={() => navigate({ name: 'add' })}>{copy.mySales.postFirst}</Button>}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{copy.mySales.title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {copy.mySales.count(listings.length)} · {copy.mySales.sub}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter your products">
        <Button type="button" size="sm" variant={statusFilter === 'ALL' ? 'default' : 'outline'} aria-pressed={statusFilter === 'ALL'} onClick={() => setStatusFilter('ALL')}>All <span className="ml-1 tabular-nums">{listings.length}</span></Button>
        <Button type="button" size="sm" variant={statusFilter === 'ACTIVE' ? 'default' : 'outline'} aria-pressed={statusFilter === 'ACTIVE'} onClick={() => setStatusFilter('ACTIVE')}>Active <span className="ml-1 tabular-nums">{activeCount}</span></Button>
        <Button type="button" size="sm" variant={statusFilter === 'INACTIVE' ? 'default' : 'outline'} aria-pressed={statusFilter === 'INACTIVE'} onClick={() => setStatusFilter('INACTIVE')}>Not active <span className="ml-1 tabular-nums">{inactiveCount}</span></Button>
      </div>

      {visibleListings.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">There are no {statusFilter === 'ACTIVE' ? 'active' : 'inactive'} products in this list.</p> : null}
      <div className="divide-y divide-border/70" aria-label="Your product listings">
        {visibleListings.map((listing) => {
          const cooldownEnds = new Date(new Date(listing.refreshedAt).getTime() + REFRESH_COOLDOWN_HOURS * 3_600_000)
          const canRefresh = listing.status === 'ACTIVE' && cooldownEnds.getTime() <= Date.now()
          const nextRefreshIn = cooldownEnds.getTime() - Date.now()
          const hours = Math.ceil(nextRefreshIn / 3_600_000)
          const rowBusy = activeAction?.id === listing.id
          const refreshing = rowBusy && activeAction?.key === 'refresh'
          const priceLabel = listing.type === 'REQUEST'
            ? listing.price === null
              ? copy.common.askPrice
              : `${copy.common.budget}: ${formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}`
            : formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)
          const locationLabel = [listing.area, listing.county].filter(Boolean).join(', ')

          return (
            <article key={listing.id} data-testid="listing-workspace-row" className="py-3.5 first:pt-1 last:pb-1">
              <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="flex min-w-0 items-start gap-3">
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'listing', id: listing.id })}
                    className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/80 bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`Open ${listing.title}`}
                  >
                    {listing.photos[0] ? (
                      <img src={listing.photos[0]} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <Camera className="size-5 text-muted-foreground" aria-hidden />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-sm bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground/80">
                        {listing.type === 'OFFER' ? 'Offer' : 'Request'}
                      </span>
                      <span className="text-[10px] font-medium capitalize text-muted-foreground">
                        {listing.status.toLowerCase().replace(/_/g, ' ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate({ name: 'edit', id: listing.id })}
                      className="mt-1 block max-w-full truncate text-left text-sm font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
                      aria-label={`Edit ${listing.title}`}
                    >
                      {listing.title}
                    </button>
                    <p className="mt-0.5 truncate text-sm font-semibold tabular-nums text-foreground">{priceLabel}</p>
                    <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      {listing.status === 'ACTIVE' ? (
                        listing.hasTrackedInventory ? (
                          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            Availability managed by tracked stock
                          </span>
                        ) : (
                        <label className="flex items-center gap-1.5">
                          Availability
                          <select
                            aria-label={`Availability for ${listing.title}`}
                            value={listing.availabilityStatus || 'UNKNOWN'}
                            disabled={rowBusy}
                            onChange={async (event) => {
                              const availabilityStatus = event.target.value
                              setActiveAction({ id: listing.id, key: 'availability' })
                              try {
                                await apiPatch(`/api/listings/${listing.id}`, { availabilityStatus })
                                await invalidate()
                                toast({ title: 'Availability updated' })
                              } catch (err) {
                                toast({ title: 'Could not update availability', description: err instanceof Error ? err.message : 'Try again.', variant: 'destructive' })
                              } finally { setActiveAction(null) }
                            }}
                            className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                          >
                            <option value="UNKNOWN">Not confirmed</option>
                            <option value="IN_STOCK">In stock</option>
                            <option value="AVAILABLE_ON_ORDER">Available on order</option>
                            <option value="OUT_OF_STOCK">Out of stock</option>
                          </select>
                        </label>
                        )
                      ) : null}
                      <span
                        key={expiryFlash?.id === listing.id ? `flash-${expiryFlash.tick}` : 'static'}
                        className={cn('text-[11px] text-muted-foreground', expiryFlash?.id === listing.id && 'flash-good')}
                      >
                        {listing.status === 'ACTIVE' ? expiryLabel(listing.expiresAt) : copy.mySales.notActive}
                      </span>
                      {locationLabel ? <span className="truncate">{locationLabel}</span> : null}
                      <span>{timeAgo(listing.refreshedAt)}</span>
                    </div>
                    {listing.photos.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => navigate({ name: 'edit', id: listing.id })}
                        className="mt-1.5 text-[11px] font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {copy.listing.addPhotoTitle} · {copy.listing.addPhotoCta}
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                  {listing.status === 'ACTIVE' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 gap-1.5 px-3 font-semibold press"
                        disabled={rowBusy}
                        onClick={() => navigate({ name: 'edit', id: listing.id })}
                      >
                        <Pencil className="size-3.5" aria-hidden /> {copy.mySales.edit}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 gap-1.5 px-2.5 text-muted-foreground press"
                        disabled={rowBusy || !canRefresh}
                        onClick={() => refreshMutation.mutate(listing.id)}
                        title={canRefresh ? copy.mySales.refresh : copy.mySales.refreshCooldown(hours)}
                      >
                        <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden />
                        {canRefresh ? copy.mySales.refresh : copy.mySales.refreshIn(hours)}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 gap-1.5 px-2.5 text-muted-foreground press"
                        onClick={() => statusMutation.mutate({ id: listing.id, status: 'FULFILLED' })}
                        disabled={rowBusy}
                      >
                        <CheckCircle2 className="size-3.5" aria-hidden /> {copy.mySales.markFulfilled}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1.5 press"
                      onClick={() => statusMutation.mutate({ id: listing.id, status: 'ACTIVE' })}
                      disabled={rowBusy}
                      title={copy.mySales.repostHint}
                    >
                      <RotateCcw className="size-3.5" aria-hidden /> {copy.mySales.repost}
                    </Button>
                  )}

                  <details className="relative">
                    <summary
                      className="flex h-9 cursor-pointer list-none items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      aria-label={`More actions for ${listing.title}`}
                    >
                      More
                    </summary>
                    <div className="absolute right-0 top-full z-30 mt-1 min-w-36 rounded-md border border-border bg-card p-1 shadow-md">
                      {(listing.status === 'ACTIVE' || listing.status === 'FULFILLED') ? (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={(event) => {
                            event.currentTarget.closest('details')?.removeAttribute('open')
                            statusMutation.mutate({ id: listing.id, status: 'ARCHIVED' })
                          }}
                          className="flex w-full items-center rounded px-2.5 py-2 text-left text-sm text-foreground hover:bg-secondary disabled:opacity-50"
                        >
                          <Archive className="mr-2 size-3.5" aria-hidden /> {copy.mySales.archive}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={rowBusy}
                        onClick={(event) => {
                          event.currentTarget.closest('details')?.removeAttribute('open')
                          setDeleteTarget(listing)
                        }}
                        className="flex w-full items-center rounded px-2.5 py-2 text-left text-sm text-destructive hover:bg-destructive/10 disabled:opacity-50"
                      >
                        <Trash2 className="mr-2 size-3.5" aria-hidden /> {copy.mySales.delete}
                      </button>
                    </div>
                  </details>
                </div>
              </div>
            </article>
          )
        })}
      </div>
      <details className="overflow-hidden rounded-2xl border border-border/80 bg-card">
        <summary className="cursor-pointer px-4 py-4 text-sm font-semibold transition-colors hover:bg-secondary/40 sm:px-5">
          Organise products into collections
          <span className="ml-2 text-xs font-normal text-muted-foreground">Optional</span>
        </summary>
        <div className="border-t border-border/70 p-4 sm:p-5">
          <ProductCollectionsManager />
        </div>
      </details>
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.mySales.deleteConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {copy.mySales.deleteConfirmBody(deleteTarget?.title ?? '')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.mySales.deleteKeep}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault()
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
              }}
            >
              {deleteMutation.isPending ? copy.mySales.deleting : copy.mySales.deleteGo}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

