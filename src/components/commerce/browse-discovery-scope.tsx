'use client'

import { Store } from 'lucide-react'
import { matchesSearchLocation } from '@/lib/search'
import { getShopShuffleSeed, groupShopsByCategory, sampleShops } from '@/lib/shop-sampling'
import type { SearchLocationIntent } from '@/lib/search'

export type BrowseDiscoveryScopeValue = 'all' | 'products' | 'shops'

const scopeOptions: Array<{ value: BrowseDiscoveryScopeValue; label: string }> = [
  { value: 'all', label: 'Everything' },
  { value: 'products', label: 'Products & services' },
  { value: 'shops', label: 'Shops' },
]

export function BrowseDiscoveryScope({
  value,
  onChange,
  onFindSuppliers,
}: {
  value: BrowseDiscoveryScopeValue
  onChange: (value: BrowseDiscoveryScopeValue) => void
  onFindSuppliers: () => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-6 overflow-x-auto border-b border-border/60" role="group" aria-label="Choose what you want to find">
      {scopeOptions.map((option) => {
        const active = value === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`relative shrink-0 whitespace-nowrap pb-2 pt-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
              active
                ? 'text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {option.label}
          </button>
        )
      })}
      <button
        type="button"
        onClick={onFindSuppliers}
        className="ml-auto shrink-0 whitespace-nowrap pb-2 pt-1 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      >
        Suppliers
      </button>
    </div>
  )
}

export interface PublicShopDirectoryEntry {
  id: string
  name: string
  photoUrl: string | null
  category: string | null
  area: string | null
  county: string | null
}

const SHOP_DIRECTORY_SAMPLE_SIZE = 4

export function ShopBlock({
  shop,
  onOpenShop,
  fallbackLabel,
}: {
  shop: PublicShopDirectoryEntry
  onOpenShop: (shopId: string) => void
  fallbackLabel?: string
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenShop(shop.id)}
      aria-label={`Open shop ${shop.name}`}
      className="group block w-full min-w-0 overflow-hidden rounded-xl border bg-card text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="block aspect-[5/3] w-full overflow-hidden bg-muted/40">
        {shop.photoUrl ? (
          <img
            src={shop.photoUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-muted-foreground">
            <Store className="size-7" aria-hidden />
          </span>
        )}
      </span>
      <span className="block min-w-0 px-3 py-2.5">
        <span className="block truncate text-sm font-semibold">{shop.name}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {[shop.area, shop.county].filter(Boolean).join(' · ') || fallbackLabel || 'Shop on Mudaala'}
        </span>
      </span>
    </button>
  )
}

export function ShopDirectoryResults({
  shops,
  loading,
  error,
  onRetry,
  onOpenShop,
  location,
}: {
  shops: PublicShopDirectoryEntry[]
  loading: boolean
  error: boolean
  onRetry: () => void
  onOpenShop: (shopId: string) => void
  location?: SearchLocationIntent | null
}) {
  const visibleShops = location
    ? shops.filter((shop) => matchesSearchLocation({ area: shop.area, county: shop.county }, location))
    : shops
  const shuffleSeed = getShopShuffleSeed()
  const groups = groupShopsByCategory(visibleShops).map((group) => ({
    ...group,
    sample: sampleShops(group.shops, SHOP_DIRECTORY_SAMPLE_SIZE, shuffleSeed),
  }))

  return (
    <section className="space-y-5" aria-labelledby="shop-directory-heading">
      <div>
        <h1 id="shop-directory-heading" className="text-2xl font-semibold tracking-tight">{location ? `Browse shops in ${location.label}` : 'Browse shops'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Find a business by name, town or its Mudaala code.</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" role="status" aria-label="Loading shops">
          {[0, 1, 2, 3].map((item) => <div key={item} className="aspect-[5/4] animate-pulse rounded-xl border bg-muted/40" />)}
        </div>
      ) : error ? (
        <div className="rounded-xl border p-4 text-sm text-muted-foreground" role="alert">
          Shops could not be loaded right now.
          <button type="button" onClick={onRetry} className="ml-2 font-semibold text-primary underline underline-offset-2">Try again</button>
        </div>
      ) : visibleShops.length === 0 ? (
        <div className="rounded-xl border border-dashed p-7 text-center">
          <Store className="mx-auto size-7 text-muted-foreground" aria-hidden />
          <p className="mt-2 text-sm font-semibold">{location ? `No public shops found in ${location.label} yet` : 'No public shops to show yet'}</p>
          <p className="mt-1 text-xs text-muted-foreground">Search by shop name or MU-CODE, or try a wider area.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.key} className="min-w-0 space-y-3" aria-labelledby={`shop-category-${group.key}`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={`shop-category-${group.key}`} className="text-base font-semibold tracking-tight">{group.label}</h2>
                <span className="shrink-0 text-xs text-muted-foreground">{group.shops.length} {group.shops.length === 1 ? 'shop' : 'shops'}</span>
              </div>
              <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" role="list" aria-label={`${group.label} shops`}>
                {group.sample.map((shop) => (
                  <div key={shop.id} role="listitem" className="w-full min-w-0">
                    <ShopBlock shop={shop} onOpenShop={onOpenShop} fallbackLabel={group.label} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  )
}
