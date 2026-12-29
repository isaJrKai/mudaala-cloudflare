'use client'

import { Compass, Handshake, Package, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { matchesSearchLocation } from '@/lib/search'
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
    <div className="-mx-1 flex min-w-0 items-center gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Choose what you want to find">
      {scopeOptions.map((option) => {
        const active = value === option.value
        const Icon = option.value === 'all' ? Compass : option.value === 'products' ? Package : Store
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-secondary',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {option.label}
          </button>
        )
      })}
      <button
        type="button"
        onClick={onFindSuppliers}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Handshake className="size-3.5" aria-hidden />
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

  return (
    <section className="space-y-3" aria-labelledby="shop-directory-heading">
      <div>
        <h1 id="shop-directory-heading" className="text-2xl font-semibold tracking-tight">{location ? `Browse shops in ${location.label}` : 'Browse shops'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Find a business by name, town or its Mudaala code.</p>
      </div>

      {loading ? (
        <div className="space-y-2" role="status" aria-label="Loading shops">
          {[0, 1, 2].map((item) => <div key={item} className="h-[72px] animate-pulse rounded-xl border bg-muted/40" />)}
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
        <div className="divide-y rounded-xl border bg-card">
          {visibleShops.map((shop) => (
            <button
              key={shop.id}
              type="button"
              onClick={() => onOpenShop(shop.id)}
              aria-label={`Open shop ${shop.name}`}
              className="flex min-h-[76px] w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            >
              {shop.photoUrl ? (
                <img src={shop.photoUrl} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg border object-cover" />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
                  <Store className="size-5" aria-hidden />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{shop.name}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {[shop.area, shop.county, shop.category].filter(Boolean).join(' · ') || 'Shop on Mudaala'}
                </span>
              </span>
              <span className="text-xs font-medium text-primary">View shop</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
'use client'

import { Compass, Handshake, Package, Store } from 'lucide-react'
import { cn } from '@/lib/utils'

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
    <div className="-mx-1 flex min-w-0 items-center gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Choose what you want to find">
      {scopeOptions.map((option) => {
        const active = value === option.value
        const Icon = option.value === 'all' ? Compass : option.value === 'products' ? Package : Store
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-secondary',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {option.label}
          </button>
        )
      })}
      <button
        type="button"
        onClick={onFindSuppliers}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Handshake className="size-3.5" aria-hidden />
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

export function ShopDirectoryResults({
  shops,
  loading,
  error,
  onRetry,
  onOpenShop,
}: {
  shops: PublicShopDirectoryEntry[]
  loading: boolean
  error: boolean
  onRetry: () => void
  onOpenShop: (shopId: string) => void
}) {
  return (
    <section className="space-y-3" aria-labelledby="shop-directory-heading">
      <div>
        <h1 id="shop-directory-heading" className="text-2xl font-semibold tracking-tight">Browse shops</h1>
        <p className="mt-1 text-sm text-muted-foreground">Find a business by name, town or its Mudaala code.</p>
      </div>

      {loading ? (
        <div className="space-y-2" role="status" aria-label="Loading shops">
          {[0, 1, 2].map((item) => <div key={item} className="h-[72px] animate-pulse rounded-xl border bg-muted/40" />)}
        </div>
      ) : error ? (
        <div className="rounded-xl border p-4 text-sm text-muted-foreground" role="alert">
          Shops could not be loaded right now.
          <button type="button" onClick={onRetry} className="ml-2 font-semibold text-primary underline underline-offset-2">Try again</button>
        </div>
      ) : shops.length === 0 ? (
        <div className="rounded-xl border border-dashed p-7 text-center">
          <Store className="mx-auto size-7 text-muted-foreground" aria-hidden />
          <p className="mt-2 text-sm font-semibold">No public shops to show yet</p>
          <p className="mt-1 text-xs text-muted-foreground">Search for a shop name or MU-CODE to find a business directly.</p>
        </div>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {shops.map((shop) => (
            <button
              key={shop.id}
              type="button"
              onClick={() => onOpenShop(shop.id)}
              aria-label={`Open shop ${shop.name}`}
              className="flex min-h-[76px] w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            >
              {shop.photoUrl ? (
                <img src={shop.photoUrl} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg border object-cover" />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
                  <Store className="size-5" aria-hidden />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{shop.name}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {[shop.area, shop.county, shop.category].filter(Boolean).join(' · ') || 'Shop on Mudaala'}
                </span>
              </span>
              <span className="text-xs font-medium text-primary">View shop</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
