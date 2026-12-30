// Ad pages - the crawlable, shareable face of every listing.
//
// This is the page a WhatsApp link opens, the page Google indexes, the page
// a buyer forwards to a cousin in another district. The in-app detail view
// stays for signed-in sellers and fast in-app browsing; THIS page is built
// for the open web: a real URL at /l/{id}, full metadata (OG + Twitter,
// canonical from APP_ORIGIN), Product JSON-LD, WhatsApp share, honest
// seller identity, and the market-check chip no other Ugandan marketplace
// has.
//
// URL shape: /l/{id}. The id IS the address - no slug to rot, and the
// metadata title carries the keywords ("Red onions · USh 5,200 / kg ·
// Mudaala"). Older keyword-style URLs resolve through the dash-tail and
// permanently redirect here, so nothing that was ever shared breaks.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { MapPin, MessageCircle, Navigation, Package, Store } from 'lucide-react'
import { PublicPhotoGallery } from '@/components/commerce/public-photo-gallery'
import { SaleSticker, StatusBadge, TypeBadge } from '@/components/commerce/badges'
import { ShareAdRow } from '@/components/commerce/share-row'
import { RelatedListings } from '@/components/commerce/related-listings'
import { SafetyCard } from '@/components/commerce/safety-card'
import { ReportButton } from '@/components/commerce/report-button'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { db, withRequestDb } from '@/lib/db'
import {
  loadAdRow,
  photosOf,
  absolutePhoto,
  placeOf,
  priceLabelOf,
  metaTitle,
  metaDescription,
} from '@/lib/ad-page'
import { siteUrl } from '@/lib/site'
import { copy } from '@/lib/copy'
import { SiteFooter } from '@/components/commerce/site-footer'
import { TagSourceAttribution } from '@/components/commerce/tag-source-attribution'
import { normalizeTagCode } from '@/lib/shop-tags'
import {
  formatPrice,
  formatQuantity,
  formatDateTime,
  timeAgo,
  expiryLabel,
  mapsSearchUrl,
} from '@/lib/format'
import { categoryLabel, countryDef, unitLabel, type ListingStatus } from '@/lib/constants'
import { getListingPriceSummary } from '@/lib/listing-pricing'
import { displayTaxonomyAttributes } from '@/lib/product-taxonomy'
import { assessListingAvailability, availabilityStatusLabel } from '@/lib/catalogue-truth'
import { effectiveVariantAvailabilityStatus } from '@/lib/catalogue-inventory'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & { searchParams: Promise<{ t?: string | string[] }> }

// Request-scoped wrapper: turns the row loader into the page contract.
// Missing or no-longer-active ads are a 404 (the segment not-found boundary
// renders the friendly "no longer available" page with similar ads); any
// URL that is not the bare id 308s to it, so exactly one canonical copy of
// every ad exists.
const loadAd = cache(async (param: string) => {
  const listing = await loadAdRow(param)
  if (!listing) notFound()
  if (listing.id !== param) permanentRedirect(`/l/${listing.id}`)
  if (listing.status !== 'ACTIVE') notFound()
  return listing
})

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return withRequestDb(async () => {
  const { id } = await params
  const listing = await loadAdRow(id)

  // Gone ads never render their page, so this branch mostly matters for the
  // split second before notFound() - keep it honest and unindexable.
  if (!listing || listing.status !== 'ACTIVE') {
    return {
      title: 'No longer available · Mudaala',
      robots: { index: false, follow: false },
    }
  }

  const photos = photosOf(listing.photos)
  // PLACEHOLDER RULE - seed photos are development fixtures, never real
  // content: they never ship as the OG/Twitter preview. Filter by path so
  // even an unflagged row that still points at /uploads/seed/ stays out.
  const publicPhotos = photos.filter((p) => !p.includes('/uploads/seed/'))
  const firstPhoto = publicPhotos.length > 0 ? absolutePhoto(publicPhotos[0]) : undefined
  // No real photo → the neutral Mudaala card (cream background, wordmark,
  // category name) stands in as the share image, so a photo-less ad still
  // previews properly and never falls back to a placeholder photo.
  const shareImage = firstPhoto ?? `${siteUrl}/api/og/listing?category=${encodeURIComponent(listing.category)}`
  const title = metaTitle(listing)
  const description = metaDescription(listing)

  return {
    title,
    description,
    alternates: { canonical: `/l/${listing.id}` },
    robots: { index: true, follow: true },
    openGraph: {
      title,
      description,
      url: `/l/${listing.id}`,
      siteName: 'Mudaala',
      type: 'website',
      // The first real photo is the preview - WhatsApp picks it up for link
      // chats. Without one, the neutral card renders instead.
      images: [shareImage],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [shareImage],
    },
  }
  })
}

// The market-check chip: the cron sweep records a daily median asking price
// per (category, unit, currency) whenever at least MIN_SAMPLE real listings
// back it. When this ad's exact market has data, the page shows it - the
// buyer walks into the WhatsApp chat knowing what the market says, not just
// what this seller asks. No data means no chip: absence stays honest.
const MARKET_WINDOW_DAYS = 7
async function marketContext(listing: { type: string; price: number | null; unit: string | null; category: string; currency: string }) {
  if (listing.type !== 'OFFER' || listing.price === null || !listing.unit) return null
  const since = new Date(Date.now() - (MARKET_WINDOW_DAYS - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const points = await db.priceSnapshot.findMany({
    where: { category: listing.category, unit: listing.unit, currency: listing.currency, date: { gte: since } },
    orderBy: { date: 'asc' },
    select: { date: true, medianPrice: true, sampleSize: true },
  })
  const latest = points[points.length - 1]
  if (!latest || latest.sampleSize < 5) return null
  return { points, latest, unit: listing.unit, currency: listing.currency }
}

// Tiny axis-less trend line for the market chip. Pure SVG, no JS, scales to
// the series' own min/max - the shape is the message, not the grid.
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const points = values
    .map((v, i) => `${((i / (values.length - 1)) * 68 + 2).toFixed(1)},${(18 - ((v - min) / span) * 14).toFixed(1)}`)
    .join(' ')
  return (
    <svg viewBox="0 0 72 20" className={className} aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default async function AdPage({ params, searchParams }: PageProps) {
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return withRequestDb(async () => {
  const { id } = await params
  const query = await searchParams
  const tagCode = normalizeTagCode(Array.isArray(query.t) ? query.t[0] : query.t)
  const listing = await loadAd(id)
  const cookieStore = await cookies()
  const referralCode = cookieStore.get('mudaala_mvp_referral')?.value
  const cameFromMvp = referralCode
    ? Boolean(await db.affiliateReferral.findFirst({
        where: {
          code: referralCode,
          partnership: {
            status: 'APPROVED',
            offer: { listingId: listing.id },
          },
        },
        select: { id: true },
      }))
    : false
  const canonicalUrl = `${siteUrl}/l/${listing.id}`

  const { passwordHash: _unused, ...owner } = listing.user
  // PLACEHOLDER RULE - seed photos are development fixtures, never real
  // content: they do not render on the ad page, and they never reach the
  // Product JSON-LD. A photo-less ad shows the neutral tile instead.
  const photos = photosOf(listing.photos).filter((p) => !p.includes('/uploads/seed/'))
  const quantity = formatQuantity(listing.quantity, listing.unit)
  const priceLabel = priceLabelOf(listing)
  const priceSummary = getListingPriceSummary(listing.price, listing.compareAtPrice)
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
  const productAttributes = displayTaxonomyAttributes(listing.taxonomyId, listing.attributes)
    .filter((attribute) => attribute.key !== 'brand' && attribute.key !== 'model')
  const shopDisplayName = owner.profile?.businessName?.trim() || owner.name
  const shopPhoto = owner.profile?.photoUrl ?? owner.profile?.coverPhotoUrl ?? null
  const activeSince = owner.profile?.createdAt ?? owner.createdAt
  const shopLocationArea = owner.profile?.area || listing.area
  const shopLocationCounty = owner.profile?.county || listing.county
  const hasShopCoordinates =
    typeof owner.profile?.lat === 'number' && Number.isFinite(owner.profile.lat) &&
    typeof owner.profile?.lng === 'number' && Number.isFinite(owner.profile.lng)
  const shopLocationLabel = [shopLocationArea, shopLocationCounty].filter(Boolean).join(', ')
  const directionsUrl = mapsSearchUrl({
    area: shopLocationArea,
    county: shopLocationCounty,
    country: countryDef(listing.country ?? 'UG').name,
    lat: owner.profile?.lat,
    lng: owner.profile?.lng,
  })
  const market = await marketContext(listing)
  // Same fire-and-forget counter the API detail uses; crawlers included,
  // because a view is a view whoever asked.
  await db.listing.update({ where: { id: listing.id }, data: { viewCount: { increment: 1 } } }).catch(() => undefined)

  // Structured data: OFFERs get full Product + Offer markup so Google can
  // surface price and availability. REQUESTs get none - a "wanted" ad is
  // not a product for sale, and pretending otherwise would be dishonest
  // markup. Verification claims, ratings, fake reviews and the contact
  // phone are omitted on purpose: none of them belong in metadata.
  const jsonLd =
    listing.type === 'OFFER'
      ? {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: listing.title,
          description: listing.description,
          ...(photos.length > 0 ? { image: photos.map(absolutePhoto) } : {}),
          category: categoryLabel(listing.category),
          offers: {
            '@type': 'Offer',
            url: canonicalUrl,
            priceCurrency: listing.currency,
            ...(listing.price !== null ? { price: listing.price } : {}),
            // Availability is seller-reported and not independently verified.
            // Do not publish it as authoritative Offer metadata.
            seller: { '@type': 'Organization', name: shopDisplayName },
          },
        }
      : null

  return (
    <div className="mx-auto min-h-dvh max-w-6xl bg-background pb-20 sm:pb-0">
      {tagCode ? <TagSourceAttribution tagCode={tagCode} /> : null}
      <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-3">
        <a href={`/#/shop/${owner.id}`} className="flex min-w-0 items-center gap-2.5" aria-label={`Visit ${shopDisplayName}`}>
          {shopPhoto ? (
            <img src={shopPhoto} alt="" className="size-9 shrink-0 rounded-md border object-cover" />
          ) : (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-secondary text-sm font-semibold">{shopDisplayName.charAt(0).toUpperCase()}</span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold tracking-tight">{shopDisplayName}</span>
            <span className="block text-[10px] uppercase tracking-[.14em] text-muted-foreground">Shop on Mudaala</span>
          </span>
        </a>
        <a
          href={`/#/listing/${listing.id}`}
          className="shrink-0 border border-border px-3 py-2 text-xs font-semibold transition-colors hover:bg-secondary"
        >
          Open in Mudaala
        </a>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4">
        {cameFromMvp ? (
          <aside className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-3 text-sm leading-relaxed text-foreground">
            Recommended by a Mudaala Most Valuable Partner. The person who shared this product may earn a reward if you complete a purchase. You buy directly from the shop. <a href="/mvp-terms" className="font-medium underline underline-offset-2">Read the programme terms</a>.
          </aside>
        ) : null}
        <section className="rounded-lg border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {listing.type === 'REQUEST' ? <TypeBadge type="REQUEST" /> : null}
                <StatusBadge status={listing.status as ListingStatus} />
                {listing.type === 'OFFER' ? <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{availabilitySummary}</span> : null}
                <span className="text-xs text-muted-foreground">{categoryLabel(listing.category)}</span>
              </div>
              <h1 className="mt-2.5 text-2xl font-bold tracking-tight">{listing.title}</h1>
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex max-w-full items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
                aria-label={copy.listing.directionsAria(shopLocationLabel || placeOf(listing))}
              >
                <MapPin className="size-4 shrink-0" aria-hidden />
                <span className="truncate">{shopLocationLabel || placeOf(listing)}</span>
                <span className="shrink-0 font-medium text-primary">
                  {hasShopCoordinates ? 'View shop on map' : 'View area on map'}
                </span>
              </a>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <p className="text-2xl font-bold text-primary tabular-nums">{priceLabel ?? 'Ask seller'}</p>
              {priceSummary.isDiscounted && listing.compareAtPrice !== null ? (
                <span className="text-sm text-muted-foreground line-through">
                  was {formatPrice(listing.compareAtPrice, null, listing.currency)}
                </span>
              ) : null}
              {listing.priceNegotiable ? <span className="text-sm text-muted-foreground">Negotiable</span> : null}
            </div>
          </div>
        </section>

        {listing.type === 'OFFER' ? (
          <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label="Availability and fulfilment">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Availability</span>
              <span className="rounded-full border bg-secondary/40 px-2.5 py-1 text-xs font-semibold">{availabilitySummary}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {listing.collectionAvailable ? <span className="rounded-full border px-3 py-1.5 text-xs font-semibold">Collection available</span> : null}
              {listing.sellerDeliveryAvailable ? <span className="rounded-full border px-3 py-1.5 text-xs font-semibold">Seller delivery available</span> : null}
              {!listing.collectionAvailable && !listing.sellerDeliveryAvailable ? <span className="text-sm text-muted-foreground">Collection / delivery to be agreed with the shop.</span> : null}
            </div>
            {listing.deliveryNotes ? <p className="mt-2 text-sm text-muted-foreground">{listing.deliveryNotes}</p> : null}
            <p className="mt-2 text-[11px] text-muted-foreground">Confirm stock, delivery fees and timing with the shop before paying.</p>
          </section>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
          <div className="min-w-0 space-y-4">
        {/* Large, uncropped product images with the same arrow-based viewer as the in-app detail page. */}
        {photos.length > 0 ? (
          <div className="relative overflow-hidden rounded-lg border border-border/80 bg-secondary/55 p-2 sm:p-3">
            <PublicPhotoGallery photos={photos} title={listing.title} />
            {priceSummary.isDiscounted && priceSummary.discountPercent !== null ? (
              <SaleSticker percent={priceSummary.discountPercent} className="absolute right-3 top-3 z-20 h-11 w-11 sm:right-4 sm:top-4 sm:h-12 sm:w-12" />
            ) : null}
          </div>
        ) : (
          // PLACEHOLDER RULE - neutral tile: flat grey, category name, a
          // small camera icon. Inline markup keeps the page JS-free.
          <div
            role="img"
            aria-label={copy.common.photoPending}
            className="flex h-48 w-full flex-col items-center justify-center gap-2 rounded-lg border bg-muted text-center"
          >
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-8 text-muted-foreground/70">
              <path d="M14.5 4h-5L7.5 6.5H5a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-2.5L14.5 4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            <span className="px-4 text-sm font-medium text-muted-foreground">{categoryLabel(listing.category)}</span>
          </div>
        )}

        <article className="rounded-lg border bg-card p-4 sm:p-5">
          {market ? (
            <div
              className="mt-3 flex items-center gap-3 rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-2"
              title={`Median asking price across active Mudaala offers in ${categoryLabel(listing.category)} per ${unitLabel(market.unit)} - every number is backed by at least 5 real listings. No estimates, no guesses.`}
            >
              <Sparkline values={market.points.map((p) => p.medianPrice)} className="h-5 w-[72px] shrink-0 text-emerald-700" />
              <p className="text-[13px] leading-snug text-emerald-900">
                <span className="font-semibold">Market check:</span> median {formatPrice(market.latest.medianPrice, null, market.currency)} /{' '}
                {unitLabel(market.unit)} across {market.latest.sampleSize} live listings
              </p>
            </div>
          ) : null}

          {listing.type === 'OFFER' && listing.variants.length > 0 ? (
            <section className="mt-4 rounded-md border bg-secondary/25 p-3" aria-label="Available product options">
              <h2 className="text-sm font-semibold">Available options</h2>
              <div className="mt-2 divide-y">
                {listing.variants.map((variant) => (
                  <div key={variant.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{variant.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {Object.entries(variant.options as Record<string, string>).map(([name, value]) => `${name}: ${value}`).join(' · ')}
                        {variant.sku ? ` · SKU ${variant.sku}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums">{formatPrice(variant.price ?? listing.price, listing.unit ? unitLabel(listing.unit) : null, listing.currency)}</p>
                      <p className="text-xs text-muted-foreground">
                        {(() => {
                          const status = effectiveVariantAvailabilityStatus({
                            trackInventory: variant.trackInventory,
                            stockQuantity: variant.stockQuantity,
                            reportedStatus: variant.availabilityStatus,
                          })
                          return status === 'UNKNOWN'
                            ? 'Availability not confirmed'
                            : status === 'OUT_OF_STOCK'
                              ? 'Out of stock · shop-reported'
                              : status === 'AVAILABLE_ON_ORDER'
                                ? 'Available on order · shop-reported'
                                : 'In stock · shop-reported'
                        })()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Open this product in Mudaala to select an option and message the shop with your exact choice.</p>
            </section>
          ) : null}

          <Separator className="my-4" />

          <h2 className="text-sm font-semibold">Details</h2>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {listing.brand ? (
              <div className="flex items-center gap-2">
                <dt className="text-muted-foreground">Brand:</dt>
                <dd className="font-medium">{listing.brand}</dd>
              </div>
            ) : null}
            {listing.model ? (
              <div className="flex items-center gap-2">
                <dt className="text-muted-foreground">Model:</dt>
                <dd className="font-medium">{listing.model}</dd>
              </div>
            ) : null}
            {productAttributes.map((attribute) => (
              <div key={attribute.key} className="flex items-center gap-2">
                <dt className="text-muted-foreground">{attribute.label}:</dt>
                <dd className="font-medium">{attribute.value}</dd>
              </div>
            ))}
            {quantity ? (
              <div className="flex items-center gap-2">
                <Package className="size-4 text-muted-foreground" aria-hidden />
                <dt className="text-muted-foreground">Quantity:</dt>
                <dd className="font-medium">{quantity}</dd>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <MapPin className="size-4 text-muted-foreground" aria-hidden />
              <dt className="text-muted-foreground">Location:</dt>
              <dd className="font-medium">{placeOf(listing)}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">Posted:</dt>
              <dd className="font-medium">{formatDateTime(listing.publishedAt)}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">Updated:</dt>
              <dd className="font-medium">{timeAgo(listing.refreshedAt)}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">Listing expiry:</dt>
              <dd className="font-medium">{expiryLabel(listing.expiresAt)}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">Seller-reported availability:</dt>
              <dd className="font-medium">
                {availabilitySummary}
              </dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">Views:</dt>
              <dd className="font-medium">{listing.viewCount}</dd>
            </div>
          </dl>

          <Separator className="my-4" />

          <h2 className="text-sm font-semibold">Description</h2>
          <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-foreground/90">{listing.description}</p>
        </article>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-4">
        {/* The seller - real account facts only: named shop, real code, real
            start date. No badges, no ratings, nothing Mudaala cannot prove. */}
        <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label={copy.listing.aboutSeller}>
          <h2 className="text-sm font-semibold">{listing.type === 'OFFER' ? copy.listing.aboutSeller : copy.listing.aboutSellerRequest}</h2>
          <div className="mt-2 flex items-center gap-3">
            {shopPhoto ? (
              <img src={shopPhoto} alt="" className="size-11 shrink-0 rounded-full border object-cover" />
            ) : (
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">
                {shopDisplayName.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate font-display text-lg font-semibold">
                <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                {shopDisplayName}
              </p>
              <p className="text-sm text-muted-foreground">
                {copy.listing.memberSince(
                  new Date(activeSince).toLocaleDateString('en', { month: 'short', year: 'numeric' }),
                )}
                {owner.profile?.area || owner.profile?.county
                  ? ` · ${[owner.profile?.area, owner.profile?.county].filter(Boolean).join(', ')}`
                  : ''}
              </p>
            </div>
          </div>
          {owner.profile?.shopCode ? (
            <p className="mt-2.5 text-sm text-muted-foreground">
              {copy.listing.shopCodeLabel}{' '}
              <span className="rounded border bg-secondary px-1.5 py-0.5 text-[13px] font-semibold tracking-widest text-foreground">
                {owner.profile.shopCode}
              </span>{' '}
              {copy.listing.shopCodeHint}
            </p>
          ) : null}
          {owner.profile?.description ? <p className="mt-2 text-sm text-muted-foreground">{owner.profile.description}</p> : null}
          {owner.profile?.hours ? <p className="mt-1 text-sm text-muted-foreground">{copy.listing.hours(owner.profile.hours)}</p> : null}
          <Button asChild variant="outline" className="press mt-3 w-full gap-1.5">
            <a href={`/#/shop/${owner.id}`} aria-label={copy.listing.visitShopAria(shopDisplayName)}>
              <Store className="size-4" aria-hidden /> {copy.listing.visitShop(shopDisplayName)}
            </a>
          </Button>
        </section>

        {/* Buyer contact starts inside Mudaala. The shared public page must
            send shoppers into the native listing view, where they can open a
            private enquiry and continue the conversation in Messages. */}
        <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label={copy.listing.contact(shopDisplayName)}>
          <div className="mt-3">
            <SafetyCard />
          </div>
          {listing.type === 'OFFER' ? <>
            <h2 className="mt-4 text-sm font-semibold">Ask the shop about this product</h2>
            <p className="mt-1 text-sm text-muted-foreground">Send a private message through Mudaala. The shop can reply when they are back online.</p>
            <Button asChild className="press mt-3 h-11 w-full gap-1.5 text-[15px]">
              <a href={`/#/listing/${encodeURIComponent(listing.id)}`}>
                <MessageCircle className="size-4" aria-hidden /> Ask the shop
              </a>
            </Button>
          </> : <h2 className="mt-4 text-sm font-semibold">{copy.listing.contact(shopDisplayName)}</h2>}
          <Button asChild variant="outline" className="press mt-2 h-11 w-full gap-1.5 text-[15px]">
            <a href={directionsUrl} target="_blank" rel="noopener noreferrer" aria-label={copy.listing.directionsAria(placeOf(listing))}>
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
        </section>
          </aside>
        </div>

        <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label={copy.listing.shareAria}>
          <ShareAdRow title={listing.title} url={canonicalUrl} priceLabel={priceLabel} />
        </section>
        {listing.type === 'OFFER' ? <RelatedListings listingId={listing.id} linkPrefix="/l/" /> : null}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 py-3 shadow-lg backdrop-blur sm:hidden">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] gap-2">
          <a
            href={`/#/listing/${encodeURIComponent(listing.id)}`}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            <MessageCircle className="size-4" aria-hidden /> Ask the shop
          </a>
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md border bg-card px-4 text-sm font-semibold"
          >
            <Navigation className="size-4" aria-hidden /> Map
          </a>
        </div>
      </div>

      <footer className="border-t px-4 py-4 pb-20 text-center text-xs text-muted-foreground sm:pb-4">
        <p>
          {copy.listing.footerHint}{' '}
          <a href="/#/browse" className="font-medium text-primary underline-offset-2 hover:underline">
            {copy.home.browseMarket}
          </a>
        </p>
      </footer>

      <SiteFooter />

      {jsonLd ? <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} /> : null}
    </div>
  )
  })
}
