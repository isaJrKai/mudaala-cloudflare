'use client'

import { useEffect, useRef, type SyntheticEvent } from 'react'
import { unitLabel } from '@/lib/constants'
import { copy } from '@/lib/copy'
import { formatPrice } from '@/lib/format'
import { listingThumbnailUrl } from '@/lib/image'
import { queueListingExposure } from '@/lib/listing-exposure-client'
import type { Listing, ListingShopOwner } from '@/lib/client'
import { PlaceholderTile } from './placeholder-tile'

type HeroListing = Listing & { user?: ListingShopOwner }

export const SPOTLIGHT_SIZE = 5

export function HomeProductHero({
  listings,
  explorationListingId,
  explorationVariant,
  onOpen,
}: {
  listings: HeroListing[]
  explorationListingId: string | null
  explorationVariant: 'control' | 'explore'
  onOpen: (id: string) => void
}) {
  return (
    <section className="min-w-0 space-y-2" aria-labelledby="spotlight-heading" data-testid="home-product-hero">
      <h2 id="spotlight-heading" className="text-base font-semibold tracking-tight">Spotlight</h2>
      {/* Phone: swipe, with the next card peeking in. Desktop: all five in a row. */}
      <ul className="flex snap-x snap-mandatory gap-3 overflow-x-auto p-0.5 pb-2 lg:grid lg:grid-cols-5 lg:overflow-visible">
        {listings.map((listing, index) => (
          <SpotlightCard
            key={listing.id}
            listing={listing}
            position={index}
            isExploration={listing.id === explorationListingId}
            explorationVariant={explorationVariant}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  )
}

function SpotlightCard({
  listing,
  position,
  isExploration,
  explorationVariant,
  onOpen,
}: {
  listing: HeroListing
  position: number
  isExploration: boolean
  explorationVariant: 'control' | 'explore'
  onOpen: (id: string) => void
}) {
  const ref = useRef<HTMLLIElement>(null)
  const photo = listing.photos[0] ?? null
  const shopName = listing.user?.profile?.businessName?.trim() || listing.user?.name
  const posBucket = Math.min(position, 3)
  const surface: 'hero' | 'spotlight-control' | 'spotlight-explore' = isExploration
    ? 'spotlight-explore'
    : explorationVariant === 'control' && position === 4
      ? 'spotlight-control'
      : 'hero'

  useEffect(() => {
    const node = ref.current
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
        queueListingExposure({ listingId: listing.id, surface, posBucket, kind: 'IMPRESSION' })
      }, 1000)
    }, { threshold: [0, 0.5] })
    observer.observe(node)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [listing.id, posBucket, surface])

  function openProduct() {
    queueListingExposure({ listingId: listing.id, surface, posBucket, kind: 'OPEN' })
    onOpen(listing.id)
  }

  function loadOriginal(event: SyntheticEvent<HTMLImageElement>) {
    if (photo && event.currentTarget.getAttribute('src') !== photo) event.currentTarget.src = photo
  }

  return (
    <li ref={ref} className="w-[44%] shrink-0 snap-start sm:w-[200px] lg:w-auto">
      <button
        type="button"
        onClick={openProduct}
        className="press block w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="relative block aspect-square overflow-hidden rounded-xl bg-secondary" data-testid="home-product-hero-media">
          {photo ? (
            <>
              {/* A soft copy of the photo fills the frame, so the real one can
                  be shown whole: no zoom, no empty bars. */}
              <img src={listingThumbnailUrl(photo)} alt="" aria-hidden onError={loadOriginal} className="absolute inset-0 size-full scale-125 object-cover opacity-60 blur-xl" />
              <img src={listingThumbnailUrl(photo)} alt="" onError={loadOriginal} className="absolute inset-0 size-full object-contain" />
            </>
          ) : (
            <PlaceholderTile category={listing.category} className="size-full" />
          )}
        </span>
        <span className="mt-2 block text-base font-bold tabular-nums">
          {formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}
        </span>
        {listing.priceNegotiable ? <span className="block text-xs text-muted-foreground">{copy.common.negotiableShort}</span> : null}
        <span className="line-clamp-2 text-sm leading-snug">{listing.title}</span>
        {shopName ? <span className="block truncate text-xs text-muted-foreground">{shopName}</span> : null}
      </button>
    </li>
  )
}
