'use client'

// One listing, scannable at a glance. Product name, price and plain metadata
// use the same left edge across the grid. A consistent landscape photo and
// whitespace create hierarchy without nested card borders or shadows.
// A missing photo shows the neutral grey tile (category name + camera icon),
// never a stock or generated image. Buyers open the product to start a Mudaala enquiry.

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Clock3, Heart, MapPin, Navigation, Package, Plus, Store, Truck } from 'lucide-react'
import { queueListingExposure } from '@/lib/listing-exposure-client'
import { formatPrice, formatQuantity, timeAgo } from '@/lib/format'
import { unitLabel } from '@/lib/constants'
import { copy } from '@/lib/copy'
import { PlaceholderTile } from './placeholder-tile'
import { TypeBadge, FreshnessDot, SaleSticker } from './badges'
import { useAddedFlash } from './basket-hooks'
import { LOVED_CAP, isLoved, lovedScopeForUser, toggleLoved, useLovedIds } from '@/lib/loved'
import { useToast } from '@/hooks/use-toast'
import { useSession } from '@/hooks/use-session'
import { apiFetch } from '@/lib/client'
import type { Listing, ListingShopOwner } from '@/lib/client'
import { listingThumbnailUrl } from '@/lib/image'
import { getListingPriceSummary } from '@/lib/listing-pricing'
import { cn } from '@/lib/utils'

// Photo rules for every card: cover fit, no shadows or nested image frame.
// The photo wrapper owns the single visible image edge.
function ListingPhoto({ listing, className }: { listing: Listing; className?: string }) {
  if (listing.photos.length > 0) {
    const original = listing.photos[0]
    const thumbnail = listingThumbnailUrl(original)
    const photoMetadata = listing.photoMetadata?.find((item) => item.url === original)
    return (
      <img
        src={thumbnail}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn('size-full object-cover', className)}
        style={photoMetadata ? {
          backgroundColor: photoMetadata.dominantColor,
          aspectRatio: String(Math.min(1, Math.max(0.75, photoMetadata.width / photoMetadata.height))),
        } : undefined}
        onError={(event) => {
          // Older photos and browsers that could not create a thumbnail remain
          // visible: retry the original once instead of leaving a broken tile.
          if (event.currentTarget.src.includes('.thumb.webp')) event.currentTarget.src = original
        }}
      />
    )
  }
  // PLACEHOLDER RULE - no photo yet: the neutral tile (flat grey, category
  // name, small camera icon), never a stock or illustrated stand-in.
  return <PlaceholderTile category={listing.category} className={className} />
}

// The heart - "I want to find this again". Guest saves stay on this phone;
// signed-in saves belong to that buyer's account. The pop plays only on a real
// save. Remounting the icon via key replays the CSS bounce every single time.
export function HeartButton({
  listingId,
  title,
  onPhoto,
  className,
}: {
  listingId: string
  title: string
  /** Dark-photo variant (block cards) vs light-surface variant (detail). */
  onPhoto?: boolean
  className?: string
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { user } = useSession()
  const scope = lovedScopeForUser(user?.id)
  const lovedIds = useLovedIds(scope)
  const loved = isLoved(lovedIds, listingId)

  async function handleToggle() {
    const result = toggleLoved(listingId, scope)
    if (user && (result === 'loved' || result === 'unloved')) {
      try {
        await apiFetch('/api/saved-products', {
          method: result === 'loved' ? 'POST' : 'DELETE',
          body: JSON.stringify({ listingId }),
        })
        // Removing a Loved product also cascades its private board memberships.
        if (result === 'unloved') {
          await queryClient.invalidateQueries({ queryKey: ['buyer-boards'] })
        }
        // Guest saves remain device-local; account saves remain account-owned.
      } catch {
        // Keep the local state consistent with the account source of truth.
        toggleLoved(listingId, scope)
        toast({ title: 'Could not update your shortlist', description: 'Your account shortlist was not changed. Please try again.' })
      }
    }
    if (result === 'full') {
      toast({
        title: 'Your shortlist is full',
        description: `You can keep up to ${LOVED_CAP} loved items. Take one off to make room for this.`,
        variant: 'destructive',
      })
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={loved}
      aria-label={loved ? `Remove ${title} from your loved items` : `Love ${title}`}
      className={cn(
        'press inline-flex items-center justify-center rounded-md',
        onPhoto ? 'size-8 bg-black/70 text-white hover:bg-black/85' : 'size-10 border bg-card text-muted-foreground hover:border-destructive/40 hover:text-destructive',
        className,
      )}
    >
      {loved ? (
        <Heart key="loved" className="heart-pop size-4 fill-destructive text-destructive motion-reduce:animate-none" aria-hidden />
      ) : (
        <Heart key="plain" className="size-4" aria-hidden />
      )}
    </button>
  )
}

// The name + price lead. Tabular numbers keep the UGX digits aligned across
// a feed of cards.
function PriceLead({ listing, compact }: { listing: Listing; compact?: boolean }) {
  if (listing.type === 'OFFER') {
    const priceSummary = getListingPriceSummary(listing.price, listing.compareAtPrice)
    return (
      <div className="mt-1 min-w-0 space-y-0.5">
        <p className={cn('max-w-full truncate font-bold leading-tight text-foreground tabular-nums', compact ? 'text-[13px] leading-tight' : 'text-sm')}>
          {formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}
        </p>
        {priceSummary.isDiscounted || listing.priceNegotiable ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[10px]">
            {priceSummary.isDiscounted ? (
              <>
                <span className="text-muted-foreground line-through tabular-nums">
                  {formatPrice(listing.compareAtPrice, null, listing.currency)}
                </span>
              </>
            ) : null}
            {listing.priceNegotiable ? (
              <span className="text-muted-foreground">{copy.common.negotiableShort}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }
  return (
    <p className={cn('mt-1 max-w-full truncate font-semibold leading-none text-foreground tabular-nums', compact ? 'whitespace-nowrap text-[12px] tracking-tight' : 'text-sm')}>
      {listing.price !== null
        ? `${copy.common.budget}: ${formatPrice(listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}`
        : listing.category === 'services' ? 'Request a quote' : copy.common.askPrice}
    </p>
  )
}

// Compact icon-led metadata keeps location, stock and freshness readable
// without allowing a long time label to push past narrow card edges.
function MetaLine({
  listing,
  quantity,
  distanceLabel,
  showPublishedAt,
}: {
  listing: Listing
  quantity: string | null
  distanceLabel?: string
  showPublishedAt?: boolean
  /** Feed surface for privacy-safe impression and open aggregation. */
  impressionSurface?: 'browse' | 'home' | 'related' | 'shop' | 'daily-drop'
  /** Zero-based position in the current rendered surface. */
  impressionPosition?: number
}) {
  const place = [listing.area, listing.county].filter(Boolean).join(', ')
  const timestamp = showPublishedAt ? listing.publishedAt : listing.refreshedAt
  const age = timeAgo(timestamp)
    .replace(/^just now$/, 'now')
    .replace(/^(\d+) min ago$/, '$1m')
    .replace(/^(\d+) hours? ago$/, '$1h')
    .replace(/^(\d+) days? ago$/, '$1d')
    .replace(/^(\d+) months? ago$/, '$1mo')
  return (
    <p className="mt-0.5 flex min-w-0 items-center gap-0.5 overflow-hidden whitespace-nowrap text-[10px] leading-tight text-muted-foreground tabular-nums">
      {place ? (
        <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
          <MapPin className="size-2.5 shrink-0" aria-hidden />
          <span className="truncate">{place}</span>
        </span>
      ) : null}
      {quantity ? (
        <>
          {place ? <span className="shrink-0 text-muted-foreground/60" aria-hidden>·</span> : null}
          <span className="inline-flex shrink-0 items-center gap-0.5">
            <Package className="size-2.5" aria-hidden />
            {quantity}
          </span>
        </>
      ) : null}
      {distanceLabel ? (
        <>
          {place || quantity ? <span className="shrink-0 text-muted-foreground/60" aria-hidden>·</span> : null}
          <span className="inline-flex shrink-0 items-center gap-0.5">
            <Navigation className="size-2.5" aria-hidden />
            {distanceLabel}
          </span>
        </>
      ) : null}
      {age ? (
        <>
          {place || quantity || distanceLabel ? <span className="shrink-0 text-muted-foreground/60" aria-hidden>·</span> : null}
          <span className="inline-flex min-w-0 shrink items-center gap-0.5 truncate">
            <Clock3 className="size-2.5 shrink-0" aria-hidden />
            <span className="truncate">{age}</span>
          </span>
        </>
      ) : null}
      <FreshnessDot refreshedAt={timestamp} />
    </p>
  )
}

interface ListingBlockProps {
  listing: Listing & { user?: ListingShopOwner }
  onOpen: (id: string) => void
  /** When provided (and the listing knows its owner), the buyer bar links to the shop. */
  onOpenShop?: (shopId: string) => void
  /** When provided (and the listing knows its owner), OFFER blocks get an
   *  add-to-basket button on the photo. Returns whether the add really
   *  happened (useAddToBasket does) so the button only flashes success
   *  honestly - void is treated as success for loose callers. */
  onAdd?: (listing: Listing & { user?: ListingShopOwner }) => boolean | void
  /** Same-name shop disambiguation, fed by the browse feed. */
  shopLabel?: string
  /** Buyer-facing distance ("850 m", "2.3 km") shown while "Near me" is on. */
  distanceLabel?: string
  /** Use the original publication timestamp for chronological new-arrival feeds. */
  showPublishedAt?: boolean
  /** Feed surface for privacy-safe impression and open aggregates. */
  impressionSurface?: 'browse' | 'home' | 'related' | 'shop' | 'daily-drop' | 'recommendations'
  /** Zero-based position in the rendered surface. */
  impressionPosition?: number
  /** Truthful, compact explanation attached to a recommendation. */
  recommendationReason?: string
}

// The same listing card serves Browse, shop catalogues, recent listings and
// saved-product shelves. A consistent 4:3 photo and fixed two-line title keep
// grid rows aligned. No nested buttons: the open affordance is a click layer
// under the photo overlays.
export function ListingBlock({ listing, onOpen, onOpenShop, onAdd, shopLabel, distanceLabel, showPublishedAt, impressionSurface, impressionPosition = 0, recommendationReason }: ListingBlockProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const posBucket = impressionPosition < 4 ? 0 : impressionPosition < 12 ? 1 : impressionPosition < 24 ? 2 : 3
  useEffect(() => {
    if (!impressionSurface || typeof IntersectionObserver === 'undefined') return
    const node = rootRef.current
    if (!node) return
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
        queueListingExposure({ listingId: listing.id, surface: impressionSurface, posBucket, kind: 'IMPRESSION' })
      }, 1000)
    }, { threshold: [0, 0.5] })
    observer.observe(node)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [listing.id, impressionSurface, posBucket])
  function openListing() {
    if (impressionSurface) {
      queueListingExposure({ listingId: listing.id, surface: impressionSurface, posBucket, kind: 'OPEN' })
    }
    onOpen(listing.id)
  }
  const quantity = formatQuantity(listing.quantity, listing.unit)
  const shop = listing.user
  const shopDisplayName = shopLabel ?? (shop?.profile?.businessName?.trim() || shop?.name)
  const shopPhoto = shop?.profile?.photoUrl ?? shop?.profile?.coverPhotoUrl ?? null
  const discountSummary = listing.type === 'OFFER'
    ? getListingPriceSummary(listing.price, listing.compareAtPrice)
    : null
  const discountPercent = listing.status === 'ACTIVE' && listing.photos.length > 0 && discountSummary?.isDiscounted
    ? discountSummary.discountPercent
    : null
  const fulfilmentAccessLabel = [
    listing.collectionAvailable === true ? 'collection' : null,
    listing.sellerDeliveryAvailable === true ? 'seller delivery' : null,
  ].filter((option): option is string => option !== null)
  const listingOpenAriaLabel = fulfilmentAccessLabel.length > 0
    ? `${copy.card.openAria(listing.title)}. Shop-reported options: ${fulfilmentAccessLabel.join(' and ')}.`
    : copy.card.openAria(listing.title)
  const [added, flashAdded] = useAddedFlash()

  return (
    <div ref={rootRef} className="group flex h-full flex-col overflow-hidden rounded-md bg-transparent transition-colors duration-200 hover:bg-secondary/25">
      <div className="block min-w-0">
        {/* Consistent landscape image height keeps cards compact and aligned. */}
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md bg-secondary">
          <ListingPhoto listing={listing} />
          <button type="button" onClick={openListing} className="absolute inset-0 z-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" aria-label={listingOpenAriaLabel} />
          <span className="pointer-events-none absolute left-1 top-1 z-10 sm:left-1.5 sm:top-1.5">
            {discountPercent !== null ? (
              <SaleSticker percent={discountPercent} className="h-9 w-9 sm:h-10 sm:w-10" />
            ) : (
              <TypeBadge type={listing.type} />
            )}
          </span>
          {listing.type === 'OFFER' ? (
            <HeartButton
              listingId={listing.id}
              title={listing.title}
              onPhoto
              // The 96px row tile on phones is too small for three overlays -
              // the heart lives on the desktop block and the detail page.
              // sm:inline-flex (not sm:block): the chip needs flex centering
              // or the heart hugs the left edge of the box.
              className="absolute right-1 top-1 z-20 size-11 rounded-full sm:right-1.5 sm:top-1.5"
            />
          ) : null}
          {listing.photos.length > 1 ? (
            <span className="pointer-events-none absolute bottom-1 left-1 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums sm:bottom-1.5 sm:left-1.5">
              {copy.card.photoCount(listing.photos.length - 1)}
            </span>
          ) : null}
          {onAdd && listing.type === 'OFFER' ? (
            <button
              type="button"
              onClick={() => flashAdded(onAdd(listing) !== false)}
              // Keep the add action visible on mobile Explore tiles as well as desktop.
              className="press absolute bottom-1.5 right-1.5 z-20 inline-flex size-8 items-center justify-center rounded-full border border-white/70 bg-black/75 text-white shadow-sm hover:bg-black/90 sm:bottom-2 sm:right-2 sm:size-9"
              aria-label={copy.card.addCartAria(listing.title)}
            >
              {added ? (
                <Check className="size-4 animate-in fade-in zoom-in-75 text-emerald-300 motion-reduce:animate-none" style={{ animationDuration: '150ms' }} aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )}
            </button>
          ) : null}
        </div>

        <button type="button" onClick={openListing} className="block w-full min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" aria-label={listingOpenAriaLabel}>
          {/* Shared inset keeps title, price and metadata aligned across cards. */}
          <div className="min-w-0 px-0.5 pb-0.5 pt-1.5 sm:px-1">
            {/* Two-line title clamp keeps price and metadata aligned in every row. */}
            <h3 className="line-clamp-2 min-h-[2.35em] text-[11px] font-semibold leading-[1.2] tracking-tight sm:text-xs">{listing.title}</h3>
            <PriceLead listing={listing} compact />
            {listing.type === 'OFFER' && (listing.collectionAvailable === true || listing.sellerDeliveryAvailable === true) ? (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {listing.collectionAvailable === true ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold leading-none text-foreground">
                    <Store className="size-2.5" aria-hidden />
                    Collection
                  </span>
                ) : null}
                {listing.sellerDeliveryAvailable === true ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold leading-none text-foreground">
                    <Truck className="size-2.5" aria-hidden />
                    Seller delivery
                  </span>
                ) : null}
              </div>
            ) : null}
            <MetaLine listing={listing} quantity={quantity} distanceLabel={distanceLabel} showPublishedAt={showPublishedAt} />
          </div>
        </button>
      </div>

      {onOpenShop && shop && shopDisplayName ? (
        // Buyer bar identifies the seller without exposing an off-platform contact shortcut.
        <div className="mt-auto px-0.5 py-0.5 sm:px-1">
          <button
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="press flex w-full min-w-0 items-center gap-1 rounded-md px-0.5 py-0.5 text-left hover:bg-secondary/60"
            aria-label={copy.card.visitShopAria(shopDisplayName)}
          >
            {shopPhoto ? (
              <img src={shopPhoto} alt="" className="size-4 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-accent text-[8px] font-bold text-accent-foreground">
                {shopDisplayName.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate text-[9px] font-medium text-foreground/80">{shopDisplayName}</span>
            <Store className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </div>
      ) : null}
      {recommendationReason ? (
        <p className="mt-0.5 px-0.5 text-[9px] leading-tight text-muted-foreground sm:px-1" title={recommendationReason}>{recommendationReason}</p>
      ) : null}
    </div>
  )
}
