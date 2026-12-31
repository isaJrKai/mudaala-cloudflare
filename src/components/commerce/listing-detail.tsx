'use client'

import Link from 'next/link'
// Listing detail - everything needed to act: what it looks like (photos),
// who is selling (the named shop), how much, where (with directions for
// pickup), and direct contact. Browsing stays open; sending an enquiry
// prompts for sign-in so the conversation can be attached to the buyer.

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, MapPin, Navigation, Package, Plus, Store, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { apiFetch, apiGet } from '@/lib/client'
import type { ListingDetail as ListingDetailT } from '@/lib/client'
import {
  formatPrice,
  formatQuantity,
  formatDateTime,
  timeAgo,
  expiryLabel,
  mapsSearchUrl,
} from '@/lib/format'
import { categoryLabel, unitLabel, countryDef } from '@/lib/constants'
import { ShareAdRow } from './share-row'
import { RelatedListings } from './related-listings'
import { SafetyCard } from './safety-card'
import { InAppEnquiryButton } from './in-app-enquiry-button'
import { ReportButton } from './report-button'
import { PlaceholderTile } from './placeholder-tile'
import { HeartButton } from './listing-card'
import { useAppStore } from '@/lib/store'
import { useAddToBasket, useAddedFlash } from './basket-hooks'
import { TypeBadge, StatusBadge, SaleSticker } from './badges'
import { ListingListSkeleton } from './skeletons'
import { ErrorState } from './listings-browse'
import { copy } from '@/lib/copy'
import { cn } from '@/lib/utils'
import { getListingPriceSummary } from '@/lib/listing-pricing'
import { displayTaxonomyAttributes } from '@/lib/product-taxonomy'
import { assessListingAvailability, availabilityStatusLabel } from '@/lib/catalogue-truth'
import { effectiveVariantAvailabilityStatus } from '@/lib/catalogue-inventory'
import { useSession } from '@/hooks/use-session'
import { Camera } from 'lucide-react'
import { ListingFulfilmentSettings } from './listing-fulfilment-settings'

function centeredPhotoIndex(gallery: HTMLDivElement): number {
  const galleryRect = gallery.getBoundingClientRect()
  const center = galleryRect.left + gallery.clientLeft + gallery.clientWidth / 2
  let nearestIndex = 0
  let nearestDistance = Number.POSITIVE_INFINITY

  Array.from(gallery.children).forEach((slide, index) => {
    if (!(slide instanceof HTMLElement)) return
    const rect = slide.getBoundingClientRect()
    const distance = Math.abs(rect.left + rect.width / 2 - center)
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearestIndex = index
    }
  })

  return nearestIndex
}

function PhotoGallery({ listing, discountPercent, className }: { listing: ListingDetailT; discountPercent: number | null; className?: string }) {
  const galleryRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    const gallery = galleryRef.current
    if (!gallery) return
    const previousBehavior = gallery.style.scrollBehavior
    gallery.style.scrollBehavior = 'auto'
    gallery.scrollLeft = 0
    gallery.style.scrollBehavior = previousBehavior
    setActiveIndex(0)
  }, [listing.id, listing.photos])

  if (listing.photos.length === 0) {
    // PLACEHOLDER RULE - no photo yet: the neutral tile (flat grey, category
    // name, small camera icon), never a stock or illustrated stand-in.
    return (
      <div className={cn("h-56 w-full sm:h-72", className)}>
        <PlaceholderTile
          category={listing.category}
          note={copy.listing.noPhotoNote}
          iconClassName="size-8"
        />
      </div>
    )
  }

  function movePhoto(direction: -1 | 1) {
    const gallery = galleryRef.current
    if (!gallery) return
    const currentIndex = centeredPhotoIndex(gallery)
    const nextIndex = Math.min(listing.photos.length - 1, Math.max(0, currentIndex + direction))
    const nextSlide = gallery.children.item(nextIndex)
    if (!(nextSlide instanceof HTMLElement)) return
    // Use the slide's actual offset rather than assuming every slide is exactly
    // one clientWidth wide. Update the indicator with the requested destination
    // immediately; the scroll event remains responsible for swipe gestures.
    setActiveIndex(nextIndex)
    const galleryRect = gallery.getBoundingClientRect()
    const slideRect = nextSlide.getBoundingClientRect()
    const targetLeft = gallery.scrollLeft + slideRect.left - galleryRect.left - gallery.clientLeft
    const previousBehavior = gallery.style.scrollBehavior
    gallery.style.scrollBehavior = 'auto'
    gallery.scrollLeft = targetLeft
    gallery.style.scrollBehavior = previousBehavior
  }

  return (
    <section className={cn("relative min-w-0", className)} aria-label={copy.listing.photosOfAria(listing.title)}>
      {discountPercent !== null ? (
        <SaleSticker percent={discountPercent} className="absolute right-3 top-3 z-20 h-11 w-11 sm:right-4 sm:top-4 sm:h-12 sm:w-12" />
      ) : null}
      <div
        ref={galleryRef}
        className="flex h-[min(70vh,560px)] min-h-72 snap-x snap-mandatory overflow-x-auto scroll-smooth scrollbar-slim bg-secondary/55 p-2 sm:p-4"
        role="region"
        aria-roledescription="carousel"
        onScroll={(event) => {
          const gallery = event.currentTarget
          if (gallery.clientWidth > 0) {
            setActiveIndex(centeredPhotoIndex(gallery))
          }
        }}
      >
        {listing.photos.map((photo, i) => (
          <div key={photo} className="flex h-full w-full shrink-0 snap-center items-center justify-center overflow-hidden border border-border/70 bg-background">
            <img
              src={photo}
              alt={copy.listing.photoAlt(listing.title, i, listing.photos.length)}
              loading={i === 0 ? 'eager' : 'lazy'}
              className="size-full object-contain"
            />
          </div>
        ))}
      </div>

      {listing.photos.length > 1 ? (
        <>
          <button
            type="button"
            onClick={() => movePhoto(-1)}
            disabled={activeIndex === 0}
            aria-label="Previous product photo"
            className="absolute left-3 top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border bg-card/95 text-foreground shadow-sm transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => movePhoto(1)}
            disabled={activeIndex === listing.photos.length - 1}
            aria-label="Next product photo"
            className="absolute right-3 top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border bg-card/95 text-foreground shadow-sm transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronRight className="size-5" aria-hidden />
          </button>
          <span
            className="absolute bottom-3 right-3 rounded-full bg-black/75 px-2.5 py-1 text-xs font-medium text-white"
            aria-live="polite"
            aria-atomic="true"
          >
            {activeIndex + 1} / {listing.photos.length}
          </span>
        </>
      ) : null}
    </section>
  )
}

export function ListingDetail({ id }: { id: string }) {
  const { navigate } = useAppStore()
  const addToBasket = useAddToBasket()
  const [added, flashAdded] = useAddedFlash()
  const { user } = useSession()
  const [selectedVariantId, setSelectedVariantId] = useState('')
  const [offerAmount, setOfferAmount] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['listing', id],
    queryFn: () => apiGet<{ listing: ListingDetailT }>(`/api/listings/${id}`),
  })

  // The canonical ad-page URL: window origin + /l/{id}. Derived during
  // render, not synced through state - the origin is stable for the life of
  // the page, and only the browser ever has a listing to share (the query
  // only runs client-side), so no SSR guard is needed in practice.
  const listing = data?.listing
  const variants = listing?.variants ?? []
  const selectedVariant = variants.find((variant) => variant.id === selectedVariantId) ?? variants[0] ?? null
  const selectedVariantAvailability = selectedVariant
    ? effectiveVariantAvailabilityStatus({
        trackInventory: selectedVariant.trackInventory,
        stockQuantity: selectedVariant.stockQuantity,
        reportedStatus: selectedVariant.availabilityStatus,
      })
    : null
  const displayedPrice = selectedVariant?.price ?? listing?.price ?? null
  const shareUrl = listing ? `${window.location.origin}/l/${listing.id}` : null
  const trackEngagement = (event: 'SHARE_CLICK') => {
    if (!listing) return
    void apiFetch(`/api/listings/${encodeURIComponent(listing.id)}/engagement`, {
      method: 'POST',
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => undefined)
  }

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
          <ArrowLeft className="size-4" aria-hidden /> {copy.listing.backToBrowse}
        </Button>
        <ListingListSkeleton count={2} />
      </div>
    )
  }

  if (isError || !data || !listing) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
          <ArrowLeft className="size-4" aria-hidden /> {copy.listing.backToBrowse}
        </Button>
        <ErrorState message={error instanceof Error ? error.message : copy.listing.loadError} onRetry={() => refetch()} />
      </div>
    )
  }

  const quantity = formatQuantity(listing.quantity, listing.unit)
  const productAttributes = displayTaxonomyAttributes(listing.taxonomyId, listing.attributes)
  const sharePriceLabel = listing.price !== null ? formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency) : null
  const priceSummary = listing.type === 'OFFER' && !selectedVariant
    ? getListingPriceSummary(listing.price, listing.compareAtPrice)
    : null
  const shopDisplayName = listing.user.profile?.businessName?.trim() || listing.user.name
  const shopPhoto = listing.user.profile?.photoUrl ?? listing.user.profile?.coverPhotoUrl ?? null
  const shopLocationArea = listing.user.profile?.area || listing.area
  const shopLocationCounty = listing.user.profile?.county || listing.county
  const hasShopCoordinates =
    typeof listing.user.profile?.lat === 'number' && Number.isFinite(listing.user.profile.lat) &&
    typeof listing.user.profile?.lng === 'number' && Number.isFinite(listing.user.profile.lng)
  const shopLocationLabel = [shopLocationArea, shopLocationCounty].filter(Boolean).join(', ')
  const directionsUrl = mapsSearchUrl({
    area: shopLocationArea,
    county: shopLocationCounty,
    country: countryDef(listing.country ?? 'UG').name,
    lat: listing.user.profile?.lat,
    lng: listing.user.profile?.lng,
  })
  const availability = assessListingAvailability({
    status: listing.availabilityStatus,
    updatedAt: listing.availabilityUpdatedAt,
    category: listing.category,
  })
  const availabilitySummary = availability.kind === 'UNKNOWN'
    ? 'Availability not confirmed'
    : availability.kind === 'STALE'
      ? `Last shop update: ${availabilityStatusLabel(availability.status).toLowerCase()} · ${timeAgo(availability.confirmedAt!)} · please reconfirm with the shop`
      : `${availabilityStatusLabel(availability.status)} · shop-reported · updated ${timeAgo(availability.confirmedAt!)}`

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
        <ArrowLeft className="size-4" aria-hidden /> {copy.listing.backToBrowse}
      </Button>

      <article className="overflow-hidden rounded-lg border bg-card lg:grid lg:grid-cols-2 lg:items-start">
        <PhotoGallery
          key={listing.id + ':' + (selectedVariant?.id ?? 'base')}
          listing={selectedVariant?.photos.length ? { ...listing, photos: selectedVariant.photos } : listing}
          discountPercent={listing.status === 'ACTIVE' && priceSummary?.isDiscounted ? priceSummary.discountPercent : null}
          className="lg:sticky lg:top-4 lg:self-start"
        />

        <div className="min-w-0 p-4 sm:p-5 lg:p-6">
          <div className="flex flex-wrap items-center gap-2">
            {listing.type === 'REQUEST' ? <TypeBadge type="REQUEST" /> : null}
            <StatusBadge status={listing.status} />
            {selectedVariant ? (
              <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                {selectedVariantAvailability === 'UNKNOWN' ? 'Availability not confirmed' : ({ IN_STOCK: 'In stock', AVAILABLE_ON_ORDER: 'Available on order', OUT_OF_STOCK: 'Out of stock' } as const)[selectedVariantAvailability!]}
                {selectedVariant.trackInventory ? ' · inventory-tracked' : ' · shop-reported'}
              </span>
            ) : <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{availabilitySummary}</span>}
            <span className="text-xs text-muted-foreground">{categoryLabel(listing.category)}</span>
          </div>

          <h1 className="mt-2.5 text-xl font-bold tracking-tight">{listing.title}</h1>

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex max-w-full items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
            aria-label={copy.listing.directionsAria(shopLocationLabel || [listing.area, listing.county].filter(Boolean).join(', '))}
          >
            <MapPin className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{shopLocationLabel || [listing.area, listing.county].filter(Boolean).join(', ')}</span>
            <span className="shrink-0 font-medium text-primary">
              {hasShopCoordinates ? 'View shop on map' : 'View area on map'}
            </span>
          </a>

          {variants.length > 0 ? (
            <section className="mt-4 rounded-md border bg-secondary/25 p-3" aria-label="Choose product option">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold">Choose an option</p>
                <span className="text-xs text-muted-foreground">{variants.length} options</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {variants.map((variant) => {
                  const status = effectiveVariantAvailabilityStatus({
                    trackInventory: variant.trackInventory,
                    stockQuantity: variant.stockQuantity,
                    reportedStatus: variant.availabilityStatus,
                  })
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={selectedVariant?.id === variant.id}
                      onClick={() => setSelectedVariantId(variant.id)}
                      disabled={status === 'OUT_OF_STOCK'}
                      className={cn(
                        'rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                        selectedVariant?.id === variant.id ? 'border-primary bg-primary/10 text-foreground' : 'bg-card hover:bg-accent',
                      )}
                    >
                      {variant.label}
                      {status === 'OUT_OF_STOCK' ? ' · Out of stock' : status === 'UNKNOWN' ? ' · Unconfirmed' : ''}
                    </button>
                  )
                })}
              </div>
              {selectedVariant ? (
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {Object.entries(selectedVariant.options).map(([name, value]) => (
                    <span key={name}>{name}: <strong className="font-medium text-foreground">{value}</strong></span>
                  ))}
                  {selectedVariant.sku ? <span>SKU: {selectedVariant.sku}</span> : null}
                </div>
              ) : null}
            </section>
          ) : null}

          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-2xl font-bold text-primary tabular-nums">
              {displayedPrice === null && listing.category === 'services' ? 'Request a quote' : formatPrice(displayedPrice, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}
            </p>
            {/* The reference price is seller-entered; validation checks the
                arithmetic but does not independently verify historical pricing. */}
            {priceSummary?.isDiscounted ? (
              <>
                <span className="text-sm text-muted-foreground line-through tabular-nums">
                  {copy.common.was} {formatPrice(listing.compareAtPrice, null, listing.currency)}
                </span>
              </>
            ) : null}
            {listing.priceNegotiable ? <span className="text-sm text-muted-foreground">{copy.common.negotiable}</span> : null}
            {/* The heart lives with the price: "come back to this one" sits
                right next to "this is what it costs". OFFERs only, like the
                basket - a shortlist of things you can actually take. */}
            {listing.type === 'OFFER' ? (
              <HeartButton
                listingId={listing.id}
                title={listing.title}
                className="ml-auto self-center"
              />
            ) : null}
          </div>

          {listing.type === 'OFFER' ? (
            <section className="mt-2 space-y-1.5" aria-label="Collection and delivery">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Shop-reported fulfilment options">
                {listing.collectionAvailable === true ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground">
                    <Store className="size-3.5" aria-hidden />
                    Collection
                  </span>
                ) : null}
                {listing.sellerDeliveryAvailable === true ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground">
                    <Truck className="size-3.5" aria-hidden />
                    Seller delivery
                  </span>
                ) : null}
                {listing.collectionAvailable !== true && listing.sellerDeliveryAvailable !== true ? (
                  <span className="text-xs font-semibold text-foreground">Ask the shop</span>
                ) : null}
              </div>
              {listing.deliveryNotes ? <p className="text-sm text-muted-foreground">{listing.deliveryNotes}</p> : null}
              <p className="text-[11px] text-muted-foreground">Confirm stock, delivery fees and timing with the shop before paying.</p>
            </section>
          ) : null}

          {/* The buy action, next to the price where buy intent lives.
              OFFERs only: a REQUEST is someone offering to sell to YOU.
              The flash only plays when the basket really took the item -
              addToBasket reports back. */}
          {listing.type === 'OFFER' && variants.length === 0 ? (
            <Button
              variant="secondary"
              className="press mt-3 h-10 w-full gap-1.5 text-[15px]"
              onClick={() => flashAdded(addToBasket(listing))}
            >
              {added ? (
                <>
                  <Check
                    className="size-4 animate-in fade-in zoom-in-75 text-emerald-700 motion-reduce:animate-none"
                    style={{ animationDuration: '150ms' }}
                    aria-hidden
                  />
                  {copy.listing.addedToCart}
                </>
              ) : (
                <>
                  <Plus className="size-4" aria-hidden /> {copy.listing.addToCart}
                </>
              )}
            </Button>
          ) : null}

          {listing.type === 'OFFER' && listing.status === 'ACTIVE' && listing.priceNegotiable && listing.category !== 'services' && user?.id !== listing.userId ? (
            <section className="mt-4 rounded-xl border-2 border-primary/25 bg-primary/[0.035] p-3 sm:p-4" aria-label="Make a price offer">
              <div>
                <h2 className="text-sm font-semibold">Make an offer</h2>
                <p className="mt-1 text-xs text-muted-foreground">Suggest your price. The seller can accept or reply in Mudaala Messages.</p>
              </div>
              <div className="mt-3 space-y-1.5">
                <label htmlFor="listing-offer-amount" className="text-xs font-medium">Your offer</label>
                <Input id="listing-offer-amount" type="number" inputMode="numeric" min={1} max={100000000} step={1} value={offerAmount} onChange={(event) => setOfferAmount(event.target.value)} placeholder="Enter amount" />
              </div>
              {Number.isSafeInteger(Number(offerAmount)) && Number(offerAmount) > 0 && Number(offerAmount) <= 100000000 ? (
                <InAppEnquiryButton
                  key={listing.id + '-' + (selectedVariant?.id ?? '') + '-' + offerAmount}
                  listingId={listing.id}
                  variantId={selectedVariant?.id}
                  shopName={shopDisplayName}
                  initialMessage={'I would like to offer ' + formatPrice(Number(offerAmount), listing.unit ? unitLabel(listing.unit) : null, listing.currency) + ' for ' + listing.title + (selectedVariant ? ' (' + selectedVariant.label + ')' : '') + '. Can you accept this price?'}
                  label="Send offer to shop"
                  variant="default"
                  className="mt-3 h-10 w-full"
                />
              ) : <Button type="button" disabled className="mt-3 w-full">Enter a valid offer amount</Button>}
              <p className="mt-2 text-[11px] text-muted-foreground">An offer is a message, not a confirmed order or payment.</p>
            </section>
          ) : null}

          {/* Who you would be buying from - the seller's own shop name, said
              back to the buyer in plain words. */}
          <div className="mt-3 flex items-center gap-2.5 rounded-md border bg-secondary/40 px-3 py-2.5">
            {shopPhoto ? (
              <img src={shopPhoto} alt="" className="size-10 shrink-0 rounded-full border object-cover" />
            ) : (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">
                {shopDisplayName.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {listing.type === 'OFFER' ? copy.listing.buyFrom : copy.listing.sellTo}
              </p>
              <p className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                <Store className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                {shopDisplayName}
              </p>
            </div>
          </div>
          {user?.id === listing.userId && listing.status === 'ACTIVE' && listing.type === 'OFFER' ? (
            <ListingFulfilmentSettings
              key={listing.id}
              listingId={listing.id}
              availabilityStatus={listing.availabilityStatus ?? 'UNKNOWN'}
              availabilityUpdatedAt={listing.availabilityUpdatedAt ?? null}
              collectionAvailable={listing.collectionAvailable ?? false}
              sellerDeliveryAvailable={listing.sellerDeliveryAvailable ?? false}
              deliveryNotes={listing.deliveryNotes ?? null}
              hasTrackedInventory={listing.hasTrackedInventory ?? false}
            />
          ) : null}

          {listing.type === 'OFFER' && listing.status === 'ACTIVE' && user?.id !== listing.userId ? (
            <div className="mt-3">
              <InAppEnquiryButton
                listingId={listing.id}
                variantId={selectedVariant?.id}
                shopName={shopDisplayName}
                initialMessage={selectedVariant
                  ? `Hello, I'm interested in ${listing.title} · ${selectedVariant.label}. Is this option available?`
                  : `Hello, I'm interested in ${listing.title}. Is it available?`}
                label={listing.category === 'services' ? 'Ask for a quote' : 'Ask the shop'}
                variant="default"
                className="press h-11 w-full gap-1.5 text-[15px]"
              />
              <p className="mt-1.5 text-center text-xs text-muted-foreground">Your enquiry stays with this product in Mudaala Messages.</p>
            </div>
          ) : null}

          {listing.status !== 'ACTIVE' ? (
            <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {listing.status === 'FULFILLED'
                ? copy.listing.fulfilledNote
                : listing.status === 'EXPIRED'
                  ? copy.listing.expiredNote
                  : copy.listing.archivedNote}
            </p>
          ) : null}

          {/* The seller's own photo-less ad: the one nudge that helps. Photos
              get more calls, and the upload button is right here. */}
          {user?.id === listing.userId && listing.photos.length === 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-primary/30 bg-accent/40 px-3 py-2.5">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground/85">
                <Camera className="size-4 shrink-0 text-primary" aria-hidden />
                {copy.listing.addPhotoTitle}
              </p>
              <Button size="sm" className="press h-8" onClick={() => navigate({ name: 'edit', id: listing.id })}>
                {copy.listing.addPhotoCta}
              </Button>
            </div>
          ) : null}

          <Separator className="my-4" />

          <h2 className="text-sm font-semibold">{copy.listing.description}</h2>
          <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-foreground/90">{listing.description}</p>

          <Separator className="my-4" />

          {productAttributes.length > 0 ? (
            <section className="mt-4 rounded-xl border bg-secondary/25 p-3 sm:p-4" aria-label="Product specifications">
              <h2 className="text-sm font-semibold">Product specifications</h2>
              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {productAttributes.map((attribute) => (
                  <div key={attribute.key} className="min-w-0 rounded-md border bg-card px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">{attribute.label}</dt>
                    <dd className="mt-0.5 break-words text-sm font-semibold">{attribute.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          <h2 className="mt-4 text-sm font-semibold">{copy.listing.details}</h2>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {quantity ? (
              <div className="flex items-center gap-2">
                <Package className="size-4 text-muted-foreground" aria-hidden />
                <dt className="text-muted-foreground">{copy.listing.quantity}:</dt>
                <dd className="font-medium tabular-nums">{quantity}</dd>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <MapPin className="size-4 text-muted-foreground" aria-hidden />
              <dt className="text-muted-foreground">{copy.listing.location}:</dt>
              <dd className="font-medium">{[listing.area, listing.county].filter(Boolean).join(', ')}</dd>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{copy.listing.updated}:</span>
              <dd className="flex items-center gap-1.5 font-medium">
                {timeAgo(listing.refreshedAt)}
              </dd>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{copy.listing.views}:</span>
              <dd className="font-medium tabular-nums">{listing.viewCount}</dd>
            </div>
            <div className="text-muted-foreground sm:col-span-2 tabular-nums">
              {copy.listing.posted(formatDateTime(listing.publishedAt), expiryLabel(listing.expiresAt))}
            </div>
          </dl>
        </div>

        {/* Keep safety guidance and directions here; buyer-to-seller contact
            starts in the Mudaala enquiry thread above. */}
        <div className="border-t bg-secondary/40 p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold">Before you visit</h2>
          <div className="mt-3">
            <SafetyCard />
          </div>
          <Button asChild variant="outline" className="press mt-2 h-11 w-full gap-1.5 text-[15px]">
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={copy.listing.directionsAria([listing.area, listing.county].filter(Boolean).join(', '))}
            >
              <Navigation className="size-4" aria-hidden /> {copy.listing.directions}
              <span className="text-xs font-normal text-muted-foreground">{copy.listing.directionsHint}</span>
            </a>
          </Button>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <ReportButton targetType="LISTING" targetId={listing.id} noun="ad" />
            <Link href="/contact" className="text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
              Get help from Mudaala
            </Link>
          </div>
        </div>
      </article>

      {/* Share - every ad carries its own shareable ad-page URL, so what a
          seller forwards on WhatsApp opens as a real web page with photos,
          price and the shop, not a dead app fragment. */}
      {shareUrl ? (
        <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label={copy.listing.shareAria}>
          <ShareAdRow
            title={listing.title}
            url={shareUrl}
            priceLabel={sharePriceLabel}
            onShare={() => {
              trackEngagement('SHARE_CLICK')
              if (user?.id === listing.userId && listing.photos.length > 0) {
                const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date())
                void apiFetch('/api/growth/events', {
                  method: 'POST',
                  body: JSON.stringify({
                    eventType: 'PRODUCT_PHOTOS_SHARE_INITIATED',
                    entityId: listing.id,
                    idempotencyKey: `product-photos-share:${listing.id}:${day}`,
                  }),
                  keepalive: true,
                }).catch(() => undefined)
              }
            }}
          />
        </section>
      ) : null}

      {/* Seller - real account info; no verification claims are made. */}
      <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label={copy.listing.aboutSeller}>
        <h2 className="text-sm font-semibold">{listing.type === 'OFFER' ? copy.listing.aboutSeller : copy.listing.aboutSellerRequest}</h2>
        <div className="mt-2 flex items-center gap-3">
          {shopPhoto ? (
            <img src={shopPhoto} alt="" className="size-11 shrink-0 rounded-md border object-cover" />
          ) : (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-sm font-semibold text-accent-foreground">
              {shopDisplayName.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            {/* The shop name the seller chose - this is their space, named by them.
                Serif is reserved for exactly this: the shop's name. */}
            <p className="flex items-center gap-1.5 truncate font-display text-[17px] font-semibold">
              {shopDisplayName}
              <Store className="size-3.5 text-muted-foreground" aria-hidden />
            </p>
            <p className="text-sm text-muted-foreground">
              {listing.user.profile?.area || listing.user.profile?.county
                ? [listing.user.profile?.area, listing.user.profile?.county].filter(Boolean).join(', ') + ' · '
                : ''}
              {copy.listing.memberSince(new Date(listing.user.createdAt).toLocaleDateString('en', { month: 'short', year: 'numeric' }))}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          className="press mt-3 w-full gap-1.5"
          onClick={() => navigate({ name: 'shop', id: listing.userId })}
          aria-label={copy.listing.visitShopAria(shopDisplayName)}
        >
          <Store className="size-4" aria-hidden /> {copy.listing.visitShop(shopDisplayName)}
        </Button>
        {listing.user.profile?.description ? (
          <p className="mt-2.5 text-sm text-muted-foreground">{listing.user.profile.description}</p>
        ) : null}
        {listing.user.profile?.hours ? <p className="mt-1 text-sm text-muted-foreground">{copy.listing.hours(listing.user.profile.hours)}</p> : null}
      </section>

      {listing.type === 'OFFER' ? <RelatedListings listingId={listing.id} /> : null}
    </div>
  )
}

