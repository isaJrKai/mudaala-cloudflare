'use client'

import { useEffect, useRef } from 'react'
import { listingThumbnailUrl } from '@/lib/image'
import { queueListingExposure } from '@/lib/listing-exposure-client'
import type { Listing, ListingShopOwner } from '@/lib/client'
import { PlaceholderTile } from './placeholder-tile'

type HeroListing = Listing & { user?: ListingShopOwner }

export function HomeProductHero({
  listing,
  onOpen,
}: {
  listing: HeroListing
  onOpen: (id: string) => void
}) {
  const rootRef = useRef<HTMLElement>(null)
  const photo = listing.photos[0] ?? null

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
      className="min-w-0 overflow-hidden rounded-xl border bg-card"
      aria-label="Featured product"
      data-testid="home-product-hero"
    >
      <button
        type="button"
        onClick={openProduct}
        data-testid="home-product-hero-media"
        className="group relative block h-[clamp(112px,18vw,190px)] w-full overflow-hidden bg-secondary text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        aria-label={`Visit product: ${listing.title}`}
      >
        {photo ? (
          <img
            src={listingThumbnailUrl(photo)}
            alt=""
            loading="eager"
            decoding="async"
            className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
            onError={(event) => {
              if (event.currentTarget.src !== photo) event.currentTarget.src = photo
            }}
          />
        ) : (
          <PlaceholderTile category={listing.category} className="absolute inset-0 size-full" />
        )}
        <span className="absolute bottom-3 left-3 inline-flex min-h-8 items-center rounded-md bg-background/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm transition-colors group-hover:bg-background">
          Visit product →
        </span>
      </button>
    </section>
  )
}
