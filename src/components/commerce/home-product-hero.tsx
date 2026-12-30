'use client'

import { useEffect, useRef } from 'react'
import { assessListingAvailability } from '@/lib/catalogue-truth'
import { formatPrice } from '@/lib/format'
import { listingThumbnailUrl } from '@/lib/image'
import { queueListingExposure } from '@/lib/listing-exposure-client'
import type { Listing, ListingShopOwner } from '@/lib/client'
import { PlaceholderTile } from './placeholder-tile'

type HeroListing = Listing & { user?: ListingShopOwner }

export function HomeProductHero({
  listing,
  reason,
  onOpen,
  onOpenShop,
}: {
  listing: HeroListing
  reason?: string
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
}) {
  const rootRef = useRef<HTMLElement>(null)
  const photo = listing.photos[0] ?? null
  const shopName = listing.user?.profile?.businessName?.trim() || listing.user?.name || 'Local shop'
  const location = [listing.area || listing.user?.profile?.area, listing.county || listing.user?.profile?.county]
    .filter(Boolean)
    .join(', ')
  const availability = assessListingAvailability({
    status: listing.availabilityStatus,
    updatedAt: listing.availabilityUpdatedAt,
    category: listing.category,
  })
  const availabilityLabel = availability.status === 'OUT_OF_STOCK'
    ? 'The seller reports this item is out of stock'
    : availability.kind === 'UNKNOWN'
      ? 'Availability has not been confirmed by the shop'
      : availability.kind === 'STALE'
        ? 'The seller’s availability update may be out of date'
        : availability.status === 'AVAILABLE_ON_ORDER'
          ? 'The seller recently reported this is available on order'
          : 'The seller recently reported this is in stock'

  useEffect(() => {
    const node = rootRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | null = null
    let sent = false
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0]
      const visible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.5)
      if (!visible) {
        if (timer) clearTimeout(timer)
        timer = null
        return
      }
      if (sent || timer) return
      timer = setTimeout(() => {
        timer = null
        if (sent) return
        sent = true
        queueListingExposure({ listingId: listing.id, surface: 'hero', posBucket: 0, kind: 'IMPRESSION' })
      }, 1000)
    }, { threshold: [0, 0.5] })
    observer.observe(node)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [listing.id])

  function openProduct() {
    queueListingExposure({ listingId: listing.id, surface: 'hero', posBucket: 0, kind: 'OPEN' })
    onOpen(listing.id)
  }

  return (
    <section
      ref={rootRef}
      className="@container min-w-0 overflow-hidden rounded-xl border bg-card md:min-h-[280px]"
      aria-labelledby="home-product-hero-title"
      data-testid="home-product-hero"
    >
      <div data-testid="home-product-hero-layout" className="grid min-w-0 grid-cols-1 @min-[680px]:grid-cols-[minmax(0,42fr)_minmax(0,58fr)] @min-[680px]:items-center">
        <button
          type="button"
          onClick={openProduct}
          data-testid="home-product-hero-media"
          className="group relative flex min-w-0 items-center justify-center overflow-hidden bg-secondary text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          aria-label={`View ${listing.title}`}
        >
          <div data-testid="home-product-hero-media-frame" className="aspect-[16/9] max-h-[240px] w-full overflow-hidden @min-[680px]:aspect-[3/2] @min-[680px]:max-h-[280px]">
            {photo ? (
              <img
                src={listingThumbnailUrl(photo)}
                alt=""
                loading="eager"
                decoding="async"
                className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                onError={(event) => {
                  if (event.currentTarget.src !== photo) event.currentTarget.src = photo
                }}
              />
            ) : (
              <PlaceholderTile category={listing.category} className="size-full" />
            )}
          </div>
          <span className="absolute left-3 top-3 rounded-full bg-background/90 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-foreground shadow-sm">
            PRODUCT SPOTLIGHT
          </span>
        </button>

        <div className="flex min-w-0 flex-col justify-between gap-3 p-4">
          <div className="min-w-0 space-y-2">
            <div>
              <p className="text-[11px] leading-snug text-muted-foreground">A product from an active Mudaala shop</p>
              <h2 id="home-product-hero-title" className="mt-1 line-clamp-2 text-lg font-semibold leading-tight tracking-tight @min-[680px]:text-xl">
                {listing.title}
              </h2>
            </div>
            <p className="text-lg font-semibold tabular-nums">{formatPrice(listing.price, listing.unit, listing.currency)}</p>
            {listing.description ? (
              <p className="line-clamp-1 text-sm leading-snug text-muted-foreground @min-[680px]:line-clamp-2">{listing.description}</p>
            ) : null}
            <div className="space-y-0.5 border-t pt-2 text-[11px] leading-snug">
              <p className="truncate font-medium text-foreground">{shopName}</p>
              {location ? <p className="line-clamp-1 text-muted-foreground">{location}</p> : null}
              <p className="line-clamp-2 text-muted-foreground">{availabilityLabel}</p>
            </div>
            {reason ? <p className="hidden line-clamp-1 text-[11px] leading-snug text-muted-foreground @min-[680px]:block">{reason}</p> : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openProduct}
              className="press inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              View product
            </button>
            {listing.user?.id ? (
              <button
                type="button"
                onClick={() => onOpenShop(listing.user!.id)}
                className="press inline-flex min-h-10 items-center justify-center rounded-md border px-4 py-2 text-sm font-medium hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                Visit shop
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  )
}
