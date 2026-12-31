'use client'

// The shop - a seller's own space on Mudaala. Everything a buyer needs to trust
// them and browse their catalogue: who they are, where they are, when
// they are open, how to enquire about a product, and secondary direct-contact options.
// Buyers never sign in to see any of this.
// The shop's identity code (MD-XXXX) and its printable QR poster live here
// too - the poster is the seller's tool for pulling walk-up customers onto
// their page (print it, stick it on the stall, buyers scan).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, BadgeCheck, ChevronLeft, ChevronRight, Clock, ExternalLink, Eye, MapPin, Play, Pencil, Phone, Printer, QrCode, Search, Share2 } from 'lucide-react'
import { WhatsAppIcon } from '@/components/commerce/brand-icons'
import { ReportButton } from './report-button'
import QRCode from 'react-qr-code'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { apiFetch, apiGet } from '@/lib/client'
import type { ShopPage as ShopPageT, ListingShopOwner } from '@/lib/client'
import { formatPhonePretty } from '@/lib/format'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { useAddToBasket } from './basket-hooks'
import { ListingBlock } from './listing-card'
import { PublicShopCollections } from './public-shop-collections'
import { ShopShowroom } from './shop-showroom'
import { ShopFollowBar } from './shop-follow'
import { ShopTagsPanel } from './shop-tags-panel'
import { ListingGridSkeleton } from './skeletons'
import { ErrorState } from './listings-browse'
import { EmptyState } from './empty-state'
import { copy } from '@/lib/copy'
import { categoryLabel } from '@/lib/constants'
import { normalizeShopSearchQuery } from '@/lib/shop-search-terms'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

async function posterImageData(url: string | null | undefined): Promise<string | null> {
  if (!url) return null
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch { return null }
}

function posterXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&apos;')
}

async function createShopPosterFile(
  poster: HTMLElement,
  shop: { name: string; area: string | null; county: string | null; phone: string; shopCode: string; phoneConfirmed: boolean; photoUrl: string | null; coverPhotoUrl: string | null },
): Promise<File | null> {
  const qr = poster.querySelector('.poster-qr svg')
  if (!qr) return null
  const values = await Promise.all([
    posterImageData(shop.coverPhotoUrl || shop.photoUrl),
    posterImageData(shop.photoUrl),
    posterImageData('/logo.svg'),
    posterImageData('/mudaala-mark.svg'),
  ])
  if ((shop.coverPhotoUrl || shop.photoUrl) && !values[0]) return null
  if (shop.photoUrl && !values[1]) return null
  const qrMarkup = new XMLSerializer().serializeToString(qr)
  const qrData = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrMarkup)
  const location = [shop.area, shop.county].filter(Boolean).join(', ') || 'Find us on Mudaala'
  const name = posterXml(shop.name)
  const place = posterXml(location)
  const phone = posterXml(formatPhonePretty(shop.phone))
  const trustLabel = shop.phoneConfirmed ? 'Trusted Shop' : 'Local Shop'
  const cover = values[0] ? '<image href="' + values[0] + '" x="28" y="150" width="1024" height="440" preserveAspectRatio="xMidYMid slice"/>' : ''
  const profile = values[1] ? '<image href="' + values[1] + '" x="70" y="645" width="200" height="200" preserveAspectRatio="xMidYMid slice"/>' : ''
  const markHeader = values[2] ? '<image href="' + values[2] + '" x="70" y="52" width="230" height="72" preserveAspectRatio="xMinYMid meet"/>' : ''
  const mark = values[3] ? '<image href="' + values[3] + '" x="796" y="746" width="38" height="48" preserveAspectRatio="xMidYMid meet"/>' : ''
  const qrPattern = '<rect x="665" y="620" width="300" height="300" rx="24" fill="#f6f1e4"' + ' stroke="#e3dbc6" stroke-width="3"/>'
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">',
    '<defs><clipPath id="cover"><rect x="28" y="150" width="1024" height="440" rx="34"/></clipPath><clipPath id="profile"><circle cx="170" cy="745" r="100"/></clipPath><linearGradient id="shade"><stop stop-color="#10100f" stop-opacity=".05"/><stop offset="1" stop-color="#10100f" stop-opacity=".75"/></linearGradient></defs>',
    '<rect width="1080" height="1350" fill="#fbf6e9"/><path d="M0 0H1080V130C850 185 630 90 390 130S90 175 0 115Z" fill="#f4ecd9"/>',
    markHeader,
    '<text x="80" y="140" font-family="Arial,sans-serif" font-size="24" fill="#164a34">Buy and sell near you</text>',
    '<g clip-path="url(#cover)"><rect x="28" y="150" width="1024" height="440" fill="#d9d2c2"/>', cover, '<rect x="28" y="150" width="1024" height="440" fill="url(#shade)"/>',
    '<text x="590" y="310" font-family="Arial,sans-serif" font-size="70" font-weight="700" fill="#fff">Shop</text><text x="590" y="390" font-family="Arial,sans-serif" font-size="82" font-weight="800" fill="#ffd04a">Online</text><text x="590" y="455" font-family="Arial,sans-serif" font-size="48" font-weight="700" fill="#fff">with Mudaala!</text><text x="594" y="520" font-family="Arial,sans-serif" font-size="26" fill="#fff">Discover • Browse • Buy</text></g>',
    '<rect x="28" y="555" width="1024" height="410" rx="36" fill="#fffdf7" stroke="#e9d9b4" stroke-width="3"/><circle cx="170" cy="745" r="108" fill="#f2b82e"/><circle cx="170" cy="745" r="100" fill="#e7e0d1"/><g clip-path="url(#profile)">', profile, '</g>',
    '<text x="315" y="715" font-family="Arial,sans-serif" font-size="48" textLength="320" lengthAdjust="spacingAndGlyphs" font-weight="800" fill="#171717">' + name + '</text><text x="315" y="770" font-family="Arial,sans-serif" font-size="27" fill="#3b453e">⌖  ' + place + '</text><path d="M315 800H610" stroke="#eadfca" stroke-width="3"/><text x="315" y="855" font-family="Arial,sans-serif" font-size="24" textLength="300" lengthAdjust="spacingAndGlyphs" font-weight="600" fill="#171717">☎  ' + phone + '</text>',
    qrPattern, '<rect x="677" y="632" width="276" height="276" rx="14" fill="#fff"/><image href="' + qrData + '" x="686" y="641" width="258" height="258"/><rect x="785" y="740" width="60" height="60" rx="8" fill="#fff"/>', mark,
    '<rect x="678" y="928" width="276" height="42" rx="21" fill="#174a35"/><text x="816" y="957" text-anchor="middle" font-family="Arial,sans-serif" font-size="23" font-weight="700" fill="#fff">Scan to visit this shop</text><text x="816" y="1006" text-anchor="middle" font-family="Arial,sans-serif" font-size="21" font-weight="700" fill="#174a35">Shop code: ' + posterXml(shop.shopCode) + '</text>',
    '<text x="540" y="1035" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#174a35">' + posterXml(trustLabel) + '  •  Quality Products</text><text x="540" y="1080" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#174a35">Great Deals  •  Near You</text>',
    '<rect x="145" y="1120" width="790" height="112" rx="56" fill="#174a35" stroke="#f2b82e" stroke-width="7"/><text x="540" y="1190" text-anchor="middle" font-family="Arial,sans-serif" font-size="42" font-weight="800" fill="#fff">Share on WhatsApp →</text><text x="540" y="1288" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" font-style="italic" fill="#174a35">Help others discover this shop</text><path d="M0 1320H1080V1350H0Z" fill="#174a35"/></svg>'
  ].join('')
  try {
    const objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
    const image = new Image()
    image.src = objectUrl
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1080; canvas.height = 1350
    const context = canvas.getContext('2d')
    if (!context) { URL.revokeObjectURL(objectUrl); return null }
    context.drawImage(image, 0, 0)
    URL.revokeObjectURL(objectUrl)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new File([blob], shop.shopCode.toLowerCase() + '-mudaala-poster.png', { type: 'image/png' }) : null
  } catch { return null }
}
export function ShopView({ id }: { id: string }) {
  const { navigate } = useAppStore()
  const { user, isLoading: sessionLoading } = useSession()
  const isOwner = !sessionLoading && user?.id === id
  const addToBasket = useAddToBasket()
  const [listingPage, setListingPage] = useState(1)
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('')
  const [posterOpen, setPosterOpen] = useState(false)
  const posterRef = useRef<HTMLDivElement>(null)
  const [posterSharing, setPosterSharing] = useState(false)
  const [posterFile, setPosterFile] = useState<File | null>(null)
  const [posterFileReady, setPosterFileReady] = useState(false)
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false)
  // The QR encodes an absolute URL, which only exists in the browser.
  // useSyncExternalStore gives '' during SSR/hydration and the real origin
  // after mount - hydration-safe without setState-in-effect (the origin of a
  // page never changes while it is open, so no real subscription is needed).
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  )
  const shopUrl = useMemo(
    () => (origin ? `${origin}/#/shop/${id}` : ''),
    [origin, id],
  )

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearchTerm(searchTerm.trim()), 350)
    return () => window.clearTimeout(timeout)
  }, [searchTerm])

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['shop', id, listingPage, debouncedSearchTerm],
    queryFn: () => apiGet<ShopPageT>(
      `/api/shops/${encodeURIComponent(id)}?page=${listingPage}${debouncedSearchTerm ? '&q=' + encodeURIComponent(debouncedSearchTerm) : ''}`,
    ),
    // Keep the search input mounted while the next result set is loading.
    placeholderData: (previousData) => previousData,
  })

  // Only buyer searches contribute to the shop's aggregate demand insights.
  useEffect(() => {
    const shopCode = data?.shop.shopCode
    const query = searchTerm.trim()
    if (sessionLoading || isOwner || !shopCode || query.length < 2) return
    const timeout = window.setTimeout(() => {
      void apiFetch('/api/shop-search-analytics', {
        method: 'POST',
        body: JSON.stringify({ shopCode, query }),
        keepalive: true,
      }).catch(() => undefined)
    }, 900)
    return () => window.clearTimeout(timeout)
  }, [searchTerm, data?.shop.shopCode, isOwner, sessionLoading])

  useEffect(() => {
    const currentShop = data?.shop
    if (!posterOpen || !posterRef.current || !currentShop?.shopCode || !shopUrl) {
      setPosterFile(null)
      setPosterFileReady(false)
      return
    }
    let cancelled = false
    setPosterFileReady(false)
    void createShopPosterFile(posterRef.current, {
      name: currentShop.name, area: currentShop.area, county: currentShop.county,
      phone: currentShop.phone, shopCode: currentShop.shopCode, phoneConfirmed: currentShop.phoneConfirmed,
      photoUrl: currentShop.photoUrl, coverPhotoUrl: currentShop.coverPhotoUrl ?? null,
    }).then((file) => {
      if (!cancelled) { setPosterFile(file); setPosterFileReady(true) }
    }).catch(() => {
      if (!cancelled) { setPosterFile(null); setPosterFileReady(true) }
    })
    return () => { cancelled = true }
  }, [posterOpen, data, shopUrl])

  // A poster is considered generated only when its real image file is ready.
  // Download/creation is distinct from the merchant sharing it externally.
  useEffect(() => {
    if (!posterOpen || !posterFileReady || !posterFile || !isOwner) return
    const dayKey = new Date().toISOString().slice(0, 10)
    void apiFetch('/api/growth/events', {
      method: 'POST',
      body: JSON.stringify({
        eventType: 'POSTER_GENERATED',
        entityId: id,
        idempotencyKey: `poster-generated:${id}:${dayKey}`,
      }),
      keepalive: true,
    }).catch(() => undefined)
  }, [posterOpen, posterFileReady, posterFile, isOwner, id])

  // Never render a previous shop's cached/placeholder payload under a new shop URL.
  // This is a strict identity boundary: the response owner must match the route owner.
  if (isLoading || data?.shop.id !== id) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
          <ArrowLeft className="size-4" aria-hidden /> Back to browse
        </Button>
        <ListingGridSkeleton count={6} />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
          <ArrowLeft className="size-4" aria-hidden /> Back to browse
        </Button>
        <ErrorState message={error instanceof Error ? error.message : 'Could not load this shop'} onRetry={() => refetch()} />
      </div>
    )
  }

  const { shop, listings, showroomItems, listingPagination, media } = data
  const normalizedShopSearch = normalizeShopSearchQuery(debouncedSearchTerm)
  const shopSearchContactHref = normalizedShopSearch && shop.shopCode && (shop.whatsapp || shop.phone)
    ? '/api/shop-search-contact?shopCode=' + encodeURIComponent(shop.shopCode) + '&query=' + encodeURIComponent(normalizedShopSearch)
    : null
  const trackShopEngagement = (event: 'CALL_CLICK' | 'WHATSAPP_CLICK' | 'SHARE_CLICK') => {
    void apiFetch(`/api/shops/${encodeURIComponent(shop.id)}/engagement`, {
      method: 'POST',
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => undefined)
  }
  // Share link: opens WhatsApp with the text pre-written (wa.me with no
  // recipient → the sender picks the chat or status). The code rides along so
  // the shop stays findable even after forwarding. Owner says "our"; a buyer
  // forwarding the shop says "found" - same link, honest voice for whoever
  // is tapping share.
  const shareHref =
    shopUrl && shop.shopCode
      ? `https://wa.me/?text=${encodeURIComponent(
          isOwner
            ? copy.shop.shareTextOwner(shop.name, shop.shopCode, shopUrl)
            : copy.shop.shareTextBuyer(shop.name, shop.shopCode, shopUrl),
        )}`
      : null

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'browse' })}>
        <ArrowLeft className="size-4" aria-hidden /> Back to browse
      </Button>

      {/* The owner's mirror: only the seller ever sees this strip. It names
          the page as THEIRS - ownership is felt, not claimed - and answers
          the first question every new seller has ("what do customers actually
          get shown?") with a one-tap edit. A buyer loading this page never
          knows the strip exists. */}
      {isOwner ? (
        <section
          aria-label="Owner note"
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg border border-primary/20 bg-accent/60 px-3 py-2"
        >
          <Eye className="size-3.5 shrink-0 text-primary" aria-hidden />
          <p className="min-w-0 flex-1 text-xs leading-snug">
            <span className="font-semibold text-primary">{copy.shop.ownerStrip}</span>
          </p>
          <Button
            variant="outline"
            size="sm"
            className="press h-7 gap-1 border-primary/30 px-2.5 text-xs text-primary hover:bg-accent"
            onClick={() => navigate({ name: 'account' })}
          >
            <Pencil className="size-3" aria-hidden /> {copy.shop.editShop}
          </Button>
        </section>
      ) : null}

      {/* Compact shop signboard: identity and contact, then straight into products. */}
      <section className="overflow-hidden rounded-lg border bg-card" aria-label={`Shop: ${shop.name}`}>
        {shop.coverPhotoUrl ? <div className="relative h-24 overflow-hidden sm:h-32"><img src={shop.coverPhotoUrl} alt={`${shop.name} shop cover`} className="size-full object-cover" /></div> : null}
        <div className="flex items-start gap-3 p-3 sm:gap-4 sm:p-4">
          {shop.photoUrl || shop.coverPhotoUrl ? (
            <button type="button" onClick={() => setPhotoPreviewOpen(true)} aria-label={`Enlarge ${shop.name} profile photo`} className="size-14 shrink-0 overflow-hidden rounded-lg border bg-secondary sm:size-16"><img src={shop.photoUrl || shop.coverPhotoUrl || ''} alt={`${shop.name} profile`} className="size-full object-cover" /></button>
          ) : <div className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-xl font-semibold text-primary sm:size-16">{shop.name.slice(0,1).toUpperCase()}</div>}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <h1 className="flex min-w-0 flex-wrap items-center gap-2 font-display text-xl font-semibold leading-tight text-primary sm:text-2xl">
                {shop.name}
                {shop.isAdmin ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-sans text-[11px] font-semibold text-emerald-700"><BadgeCheck className="size-3.5" aria-hidden /> Admin</span> : null}
              </h1>
              <ShopFollowBar shopId={shop.id} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:text-sm">
              {shop.category ? <span>{categoryLabel(shop.category)}</span> : null}
              {shop.area || shop.county ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{[shop.area, shop.county].filter(Boolean).join(', ')}</span> : null}
              {shop.hours ? <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden />{shop.hours}</span> : null}
              {shop.phoneConfirmed ? <span className="inline-flex items-center gap-1 font-medium text-primary"><BadgeCheck className="size-3.5" aria-hidden />Phone confirmed</span> : null}
            </p>
            {shop.description ? <p className="mt-2 line-clamp-2 max-w-prose text-sm leading-relaxed text-foreground/85">{shop.description}</p> : isOwner ? (
              <p className="mt-2 text-xs text-muted-foreground">{copy.shop.writeAboutPrompt} <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => navigate({ name: 'account' })}>{copy.shop.writeAbout}</button></p>
            ) : null}
            {!isOwner ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="press inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground">
                      Contact <ChevronRight className="size-3.5 rotate-90" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={6}>
                    <DropdownMenuItem asChild>
                      <a href={`https://wa.me/${(shop.whatsapp || shop.phone).replace(/\D/g, '').replace(/^0/, '256')}`} target="_blank" rel="noopener noreferrer" onClick={() => trackShopEngagement('WHATSAPP_CLICK')} aria-label={`Contact ${shop.name} on WhatsApp`}>
                        <WhatsAppIcon className="size-4" /> WhatsApp
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a href={`tel:${shop.phone}`} onClick={() => trackShopEngagement('CALL_CLICK')}>
                        <Phone className="size-3.5" aria-hidden /> Call
                      </a>
                    </DropdownMenuItem>
                    {shop.websiteUrl ? (
                      <DropdownMenuItem asChild>
                        <a href={shop.websiteUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="size-3.5" aria-hidden /> Website
                        </a>
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="press inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground">
                      More <ChevronRight className="size-3.5 rotate-90" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={6} className="min-w-44">
                    <div className="px-1 py-1">
                      <ReportButton targetType="SHOP" targetId={shop.id} noun="shop" />
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </div>
        </div>
        <Dialog open={photoPreviewOpen} onOpenChange={setPhotoPreviewOpen}>
          <DialogContent className="max-w-[min(92vw,34rem)] p-3 sm:p-4">
            <DialogHeader><DialogTitle>{shop.name}</DialogTitle><DialogDescription>Shop profile photo</DialogDescription></DialogHeader>
            {shop.photoUrl ? <img src={shop.photoUrl} alt={`Enlarged profile photo of ${shop.name}`} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-md object-contain" /> : null}
          </DialogContent>
        </Dialog>
      </section>

      {/* Products lead the shopfront; secondary shop content follows below. */}
      <section id="shop-catalogue" aria-label="Shop catalogue" className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">Products <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{normalizedShopSearch ? `${listingPagination.total} ${listingPagination.total === 1 ? 'match' : 'matches'}` : shop.activeCount}</span></h2>
          <p className="mt-1 text-sm text-muted-foreground">Open a product to contact the shop.</p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="in-app-shop-search" className="text-sm font-semibold">Search this shop</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              id="in-app-shop-search"
              type="search"
              value={searchTerm}
              onChange={(event) => { setListingPage(1); setSearchTerm(event.target.value) }}
              placeholder="Product, brand or detail"
              maxLength={120}
              autoComplete="off"
              className="min-h-11 w-full rounded-md border bg-background py-2 pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {isFetching && debouncedSearchTerm ? <p className="text-xs text-muted-foreground" role="status">Searching this shop…</p> : null}
        </div>

        {normalizedShopSearch && listingPagination.total === 0 ? (
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <p className="text-sm text-muted-foreground">No exact match in this shop.</p>
            {!isOwner && shopSearchContactHref ? (
              <a href={shopSearchContactHref} className="inline-flex min-h-10 items-center rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
                Ask this shop about “{debouncedSearchTerm.slice(0, 80)}”
              </a>
            ) : null}
            {isOwner ? (
              <button type="button" onClick={() => { setSearchTerm(''); setDebouncedSearchTerm(''); setListingPage(1) }} className="text-xs font-medium text-primary underline underline-offset-2">
                Clear search
              </button>
            ) : null}
          </div>
        ) : listings.length === 0 ? (
          <EmptyState
            title={copy.shop.emptyOwnerTitle}
            description={isOwner ? copy.shop.emptyOwnerSub : copy.shop.emptyBuyerSub}
            action={
              isOwner ? (
                <Button className="press" onClick={() => navigate({ name: 'publish' })}>
                  {copy.common.postAnAd}
                </Button>
              ) : (
                <Button variant="outline" className="press" onClick={() => navigate({ name: 'browse' })}>
                  {copy.common.browseAll}
                </Button>
              )
            }
          />
        ) : (
          // The shared compact listing card keeps the catalogue aligned with Browse
          // across mobile, tablet and desktop.
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
            {listings.map((listing, index) => (
              <ListingBlock
                key={listing.id}
                listing={{ ...listing, user: shopOwnerFrom(shop) }}
                onOpen={(lid) => navigate({ name: 'listing', id: lid })}
                onAdd={addToBasket}
                impressionSurface="shop"
                impressionPosition={index}
              />
            ))}
          </div>
        )}
        {listingPagination.pageCount > 1 ? (
          <nav aria-label="Shop catalogue pages" className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={listingPagination.page <= 1 || isFetching}
              onClick={() => setListingPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft className="size-4" aria-hidden /> Previous
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
              Page {listingPagination.page} of {listingPagination.pageCount}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={listingPagination.page >= listingPagination.pageCount || isFetching}
              onClick={() => setListingPage((current) => Math.min(listingPagination.pageCount, current + 1))}
            >
              Next <ChevronRight className="size-4" aria-hidden />
            </Button>
          </nav>
        ) : null}
      </section>

      {/* Owner tool: the printable QR poster. Buyers never see this - they are
          already on the page. The seller prints it for the stall, a wheelbarrow
          notice or the shop window; one scan lands on this exact shop. */}
      {isOwner && shop.shopCode ? (
        <section aria-label="Your shop QR poster" className="rounded-lg border bg-card p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex size-20 shrink-0 items-center justify-center rounded-md border bg-white p-2">
              {shopUrl ? <QRCode value={shopUrl} size={64} role="img" aria-label={`QR code for ${shop.name}'s shop`} /> : null}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">{copy.shop.posterTitle}</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">{copy.shop.posterSub}</p>
              <p className="mt-1 text-xs text-muted-foreground">{copy.shop.posterCodeNote(shop.shopCode)}</p>
            </div>
            <div className="flex shrink-0 flex-col gap-2">
              <Button variant="outline" className="gap-1.5" onClick={() => setPosterOpen(true)}>
                <QrCode className="size-4" aria-hidden /> {copy.shop.posterShow}
              </Button>
              {shareHref ? (
                <Button asChild variant="outline" className="gap-1.5 border-emerald-600 text-emerald-800 hover:bg-emerald-50">
                  <a
                    href={shareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Share ${shop.name} on WhatsApp`}
                  >
                    <Share2 className="size-4" aria-hidden /> Share on WhatsApp
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
          <ShopTagsPanel shopName={shop.name} />
        </section>
      ) : null}

      <PublicShopCollections shopId={shop.id} onOpenListing={(listingId) => navigate({ name: 'listing', id: listingId })} />
      <ShopShowroom shopId={shop.id} items={showroomItems ?? []} isOwner={isOwner} />
      <ShopMediaSection shopId={shop.id} media={media ?? []} />

      {/* Shareable shop poster: real shop photos, stable QR destination and Mudaala brand assets. */}
      {posterOpen ? (
        <div className="shop-poster fixed inset-0 z-50 overflow-y-auto bg-[#f5efdf] p-3 sm:p-5" role="dialog" aria-modal="true" aria-label={'QR poster for ' + shop.name}>
          <div className="no-print mx-auto flex max-w-lg items-center justify-between pb-3">
            <p className="text-sm font-medium text-neutral-600">{copy.shop.posterHint}</p>
            <Button variant="ghost" size="sm" className="gap-1" onClick={() => setPosterOpen(false)}><ArrowLeft className="size-4" aria-hidden /> Back to shop</Button>
          </div>
          <div ref={posterRef} className="mx-auto max-w-lg overflow-hidden rounded-[1.6rem] border border-[#e7d9bb] bg-[#fbf6e9] text-neutral-950 shadow-sm">
            <header className="relative flex items-center gap-3 overflow-hidden px-5 py-4 sm:px-7">
              <img src="/logo.svg" alt="Mudaala" width="230" height="72" className="relative h-12 w-auto object-contain" />
              <p className="ml-auto text-xs font-semibold tracking-wide text-[#315b43]">Buy and sell near you</p>
            </header>
            <section className="relative mx-3 overflow-hidden rounded-[1.25rem] bg-[#d8d1c2] sm:mx-4">
              {shop.coverPhotoUrl || shop.photoUrl ? <img src={shop.coverPhotoUrl || shop.photoUrl || ''} alt={shop.name + ' shop cover'} className="h-52 w-full object-cover sm:h-64" /> : <div className="flex h-52 items-center justify-center bg-[#e9e1cf] px-8 text-center sm:h-64"><span className="font-display text-3xl font-semibold text-[#174a35]">{shop.name}</span></div>}
              <div className="absolute inset-0 bg-gradient-to-l from-black/75 via-black/25 to-transparent" />
              <div className="absolute inset-y-0 right-0 flex w-[58%] flex-col justify-center px-3 text-right sm:px-6"><p className="text-3xl font-extrabold leading-[0.95] text-white sm:text-5xl">Shop</p><p className="mt-1 inline-block text-4xl font-black leading-none text-[#ffc928] sm:text-6xl">Online</p><p className="mt-2 text-lg font-bold text-white sm:text-2xl">with Mudaala!</p><p className="mt-3 text-[10px] font-semibold tracking-wide text-white sm:text-xs">Discover <span className="text-[#ffc928]">•</span> Browse <span className="text-[#ffc928]">•</span> Buy</p></div>
            </section>
            <section className="mx-3 mt-3 grid grid-cols-1 items-center gap-3 rounded-[1.25rem] sm:grid-cols-[minmax(0,1fr)_auto] border border-[#eadfca] bg-[#fffdf7] p-3 sm:mx-4 sm:gap-5 sm:p-5">
              <div className="flex min-w-0 items-center gap-3">
                {shop.photoUrl ? <img src={shop.photoUrl} alt={shop.name + ' profile'} className="size-[4.5rem] shrink-0 rounded-full border-[3px] border-[#f2b82e] object-cover sm:size-24" /> : <div className="flex size-[4.5rem] shrink-0 items-center justify-center rounded-full border-[3px] border-[#f2b82e] bg-[#e9e1cf] font-display text-xl text-[#174a35] sm:size-24">{shop.name.slice(0, 1).toUpperCase()}</div>}
                <div className="min-w-0"><h2 className="break-words font-display text-xl font-bold leading-tight text-[#171717] sm:text-3xl">{shop.name}</h2><p className="mt-1 flex items-start gap-1 text-xs leading-snug text-neutral-700 sm:text-sm"><MapPin className="mt-0.5 size-3.5 shrink-0 text-[#174a35]" aria-hidden />{[shop.area, shop.county].filter(Boolean).join(', ') || 'Find us on Mudaala'}</p><p className="mt-2 flex items-center gap-1 text-xs font-semibold text-neutral-800 sm:text-sm"><Phone className="size-3.5 shrink-0 text-[#174a35]" aria-hidden /><span className="break-all">{formatPhonePretty(shop.phone)}</span></p></div>
              </div>
              <div className="mt-1 flex min-w-0 flex-col items-center sm:mt-0"><div className="rounded-xl border border-[#e3dbc6] bg-[#f6f1e4] p-2"><div className="poster-qr relative rounded-lg bg-white p-1.5">{shopUrl ? <QRCode value={shopUrl} size={112} level="H" role="img" aria-label={'QR code for ' + shop.name + "'s shop"} /> : null}<span className="absolute left-1/2 top-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg bg-white p-1"><img src="/mudaala-mark.svg" alt="" className="size-full object-contain" /></span></div></div><span className="mt-1.5 rounded-full bg-[#174a35] px-2.5 py-1 text-center text-[9px] font-bold leading-tight text-white sm:text-[10px]">Scan to visit this shop</span></div>
            </section>
            <div className="mx-4 mt-3 flex items-center justify-center gap-2 text-center text-[10px] font-bold text-[#174a35] sm:gap-4 sm:text-xs"><span className="flex-1">{shop.phoneConfirmed ? '✓ Phone Confirmed' : 'Local Shop'}</span><span className="h-6 w-px bg-[#efb923]" /><span className="flex-1">◇ Quality Products</span><span className="h-6 w-px bg-[#efb923]" /><span className="flex-1">↗ Great Deals</span><span className="h-6 w-px bg-[#efb923]" /><span className="flex-1">⌖ Near You</span></div>
            <footer className="relative mt-4 overflow-hidden bg-[#174a35] px-5 pb-5 pt-4 text-center text-white"><div className="absolute inset-x-0 top-0 h-2 bg-[#f2b82e]" /><div className="pointer-events-none absolute -bottom-14 -right-10 size-36 rounded-full border-[18px] border-[#f2b82e]/90" /><p className="relative font-semibold italic text-white/90">Help others discover this shop!</p><p className="relative mt-1 text-[10px] font-semibold tracking-[0.18em] text-[#f7cf69]">{shop.shopCode}</p></footer>
          </div>
          <div className="no-print mx-auto grid max-w-lg grid-cols-2 gap-2 pt-3">
            <Button className="h-12 gap-2 bg-[#174a35] text-white hover:bg-[#103b2a]" disabled={posterSharing || !posterFileReady} onClick={async () => {
              if (!posterRef.current || !shopUrl) return
              setPosterSharing(true); trackShopEngagement('SHARE_CLICK')
              try {
                if (posterFile && navigator.share && navigator.canShare?.({ files: [posterFile] })) {
                  await navigator.share({ files: [posterFile], title: shop.name + ' on Mudaala', text: 'Discover ' + shop.name + ' on Mudaala - ' + shopUrl })
                  if (isOwner) void apiFetch('/api/growth/events', { method: 'POST', body: JSON.stringify({ eventType: 'POSTER_SHARED', entityId: shop.id, idempotencyKey: `poster-shared:${shop.id}:${Date.now()}` }), keepalive: true }).catch(() => undefined)
                } else {
                  if (isOwner) void apiFetch('/api/growth/events', { method: 'POST', body: JSON.stringify({ eventType: 'POSTER_SHARE_INITIATED', entityId: shop.id, idempotencyKey: `poster-share-attempt:${shop.id}:${Date.now()}` }), keepalive: true }).catch(() => undefined)
                  window.location.assign('https://wa.me/?text=' + encodeURIComponent(copy.shop.shareTextOwner(shop.name, shop.shopCode!, shopUrl)))
                }
              } catch (error) {
                if (!(error instanceof DOMException && error.name === 'AbortError')) {
                  if (isOwner) void apiFetch('/api/growth/events', { method: 'POST', body: JSON.stringify({ eventType: 'POSTER_SHARE_INITIATED', entityId: shop.id, idempotencyKey: `poster-share-attempt:${shop.id}:${Date.now()}` }), keepalive: true }).catch(() => undefined)
                  window.location.assign('https://wa.me/?text=' + encodeURIComponent(copy.shop.shareTextOwner(shop.name, shop.shopCode!, shopUrl)))
                }
              } finally { setPosterSharing(false) }
            }}><WhatsAppIcon className="size-5" />{posterSharing || !posterFileReady ? 'Preparing…' : posterFile ? 'Share on WhatsApp' : 'Share shop link'}</Button>
            <Button variant="outline" className="h-12 gap-2 border-[#d4b45d] bg-[#fffdf7] text-[#174a35]" onClick={() => window.print()}><Printer className="size-4" aria-hidden /> Print poster</Button>
          </div>
          <p className="no-print mx-auto max-w-lg px-2 pt-2 text-center text-[11px] text-neutral-600">On your phone, WhatsApp appears in the share sheet. Choose Status to post it for your customers.</p>
        </div>
      ) : null}


    </div>
  )
}

// Catalogue cards already sit inside the shop, so the per-card shop chip is
// redundant - attach the owner identity for the record, not for navigation.
// (The shop page has no use for coordinates; nulls keep the shape honest.)
function shopOwnerFrom(shop: ShopPageT['shop']): ListingShopOwner {
  return {
    id: shop.id,
    name: shop.name,
    profile: { businessName: shop.name, photoUrl: shop.photoUrl, coverPhotoUrl: shop.coverPhotoUrl, category: shop.category, area: shop.area, county: shop.county, lat: null, lng: null },
  }
}


function ShopMediaSection({
  shopId,
  media,
}: {
  shopId: string
  media: Array<{ id: string; kind: 'IMAGE' | 'VIDEO'; canonicalUrl: string | null; caption: string | null; durationSeconds: number | null; visibility: 'SHOP_ONLY' | 'DISCOVERY'; createdAt: string }>
}) {
  const [active, setActive] = useState<string | null>(null)
  const [playbackUrl, setPlaybackUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function play(id: string) {
    setActive(id)
    setPlaybackUrl('')
    setError('')
    setLoading(true)
    try {
      const result = await apiGet<{ iframeUrl: string }>(
        '/api/media/' + encodeURIComponent(id) + '/playback?shopId=' + encodeURIComponent(shopId),
      )
      setPlaybackUrl(result.iframeUrl)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This video is not available right now.')
    } finally {
      setLoading(false)
    }
  }

  if (media.length === 0) return null
  return (
    <section className="space-y-3 border-t border-border/60 pt-4" aria-labelledby="shop-media-heading">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="shop-media-heading" className="text-base font-semibold tracking-tight">Inside the shop</h2>
          <p className="text-xs text-muted-foreground">Short videos from this merchant</p>
        </div>
        <span className="text-[11px] text-muted-foreground">{media.length} {media.length === 1 ? 'video' : 'videos'}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {media.map((item) => (
          <article key={item.id} className="overflow-hidden rounded-lg border bg-card">
            {item.kind === 'IMAGE' && item.canonicalUrl ? (
              <img src={item.canonicalUrl} alt={item.caption || 'Shop photo'} loading="lazy" className="aspect-video w-full object-cover" />
            ) : active === item.id && playbackUrl ? (
              <iframe
                src={playbackUrl}
                title={item.caption || 'Shop video'}
                className="aspect-video w-full"
                allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
                allowFullScreen
                loading="lazy"
              />
            ) : (
              <button type="button" onClick={() => void play(item.id)} className="flex aspect-video w-full items-center justify-center bg-[#e9e3d7] text-[#315b3b] hover:bg-[#e2dacb]" aria-label={'Play ' + (item.caption || 'shop video')}>
                <span className="flex size-12 items-center justify-center rounded-full border border-current/30 bg-white/70"><Play className="ml-0.5 size-4 fill-current" aria-hidden /></span>
              </button>
            )}
            <div className="space-y-2 p-3">
              <p className="line-clamp-2 text-sm">{item.caption || 'Shop video'}</p>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{item.kind === 'IMAGE' ? 'Shop photo' : item.durationSeconds ? item.durationSeconds + ' seconds' : 'Short video'}</span>
                <button type="button" onClick={() => void play(item.id)} className="font-semibold text-primary hover:underline">
                  {item.kind === 'IMAGE' ? 'Photo' : active === item.id && playbackUrl ? 'Reload video' : 'Play video'}
                </button>
              </div>
              {active === item.id && loading ? <p role="status" className="text-xs text-muted-foreground">Preparing video…</p> : null}
              {active === item.id && error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
