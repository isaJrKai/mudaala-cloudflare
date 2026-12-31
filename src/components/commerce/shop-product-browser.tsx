'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { normalizeShopSearchQuery, shopProductMatchesQuery, shopProductMatchScore } from '@/lib/shop-search-terms'
import { DiscoveryProductCard } from './discovery-product-card'

export type ShopBrowserProduct = {
  id: string
  title: string
  href: string
  photo?: string
  place: string
  priceLabel: string
  price: number | null
  currency: string
  group: string
  brand: string | null
  model: string | null
  attributes: Record<string, string | number | boolean>
}

type Props = { products: ShopBrowserProduct[]; shopCode?: string | null; canContactShop?: boolean }

const ATTRIBUTE_LABELS: Record<string, string> = {
  condition: 'Condition',
  size: 'Size',
  shoeSize: 'Shoe size',
  colour: 'Colour',
  color: 'Colour',
  storage: 'Storage',
  ram: 'RAM',
  material: 'Material',
  fit: 'Fit',
  network: 'Network',
  skinType: 'Skin type',
  volume: 'Size / volume',
  weight: 'Weight',
  origin: 'Origin',
  screenSize: 'Screen size',
}

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-UG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
  } catch {
    return currency + ' ' + value.toLocaleString('en-UG')
  }
}

export function ShopProductBrowser({ products, shopCode, canContactShop = false }: Props) {
  const priced = products.map((product) => product.price).filter((price): price is number => typeof price === 'number' && Number.isFinite(price))
  const floor = priced.length ? Math.min(...priced) : 0
  const ceiling = priced.length ? Math.max(...priced) : 0
  const [searchTerm, setSearchTerm] = useState('')
  const [minPrice, setMinPrice] = useState(floor)
  const [maxPrice, setMaxPrice] = useState(ceiling)
  const [priceActive, setPriceActive] = useState(false)
  const [brand, setBrand] = useState('')
  const [group, setGroup] = useState('')
  const [attributes, setAttributes] = useState<Record<string, string>>({})

  const brands = useMemo(() => [...new Set(products.map((p) => p.brand?.trim()).filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b)), [products])
  const attributeSource = products.filter((product) => (!group || product.group === group) && (!brand || product.brand === brand))
  const filterableAttributes = useMemo(() => {
    const keys = [...new Set(attributeSource.flatMap((p) => Object.keys(p.attributes ?? {})))]
    return keys.filter((key) => key !== 'brand' && key !== 'model').map((key) => ({
      key,
      label: ATTRIBUTE_LABELS[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()),
      options: [...new Set(attributeSource.map((p) => p.attributes?.[key]).filter((v) => v !== undefined && v !== null && String(v).trim() !== '').map(String))].sort((a, b) => a.localeCompare(b)),
    })).filter((item) => item.options.length > 1)
  }, [attributeSource])
  const groups = useMemo(() => [...new Set(products.map((p) => p.group))].sort((a, b) => a.localeCompare(b)), [products])

  const filtered = products.filter((product) => {
    if (searchTerm.trim().length >= 2 && !shopProductMatchesQuery(product, searchTerm)) return false
    if (group && product.group !== group) return false
    if (brand && product.brand !== brand) return false
    if (priceActive && (product.price === null || product.price < minPrice || product.price > maxPrice)) return false
    return Object.entries(attributes).every(([key, value]) => !value || String(product.attributes?.[key] ?? '') === value)
  })

  const searchSuggestions = useMemo(() => {
    if (searchTerm.trim().length < 2) return []
    return products
      .map((product) => ({ product, score: shopProductMatchScore(product, searchTerm) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.product.title.localeCompare(b.product.title))
      .slice(0, 8)
  }, [products, searchTerm])

  const hasExactShopMatch = searchTerm.trim().length >= 2 && products.some((product) => shopProductMatchesQuery(product, searchTerm))
  const noExactShopMatch = searchTerm.trim().length >= 2 && !hasExactShopMatch

  const alternatives = useMemo(() => {
    if (filtered.length > 0 || !noExactShopMatch) return []
    return products
      .map((product) => ({ product, score: shopProductMatchScore(product, searchTerm) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.product.title.localeCompare(b.product.title))
      .slice(0, 4)
      .map((item) => item.product)
  }, [products, filtered.length, searchTerm, noExactShopMatch])

  // Record one debounced, privacy-screened phrase for this shop only.
  const lastTrackedSearch = useRef('')
  useEffect(() => {
    const query = searchTerm.trim()
    if (!shopCode || query.length < 2) {
      lastTrackedSearch.current = ''
      return
    }
    const signature = shopCode + ':' + query.toLocaleLowerCase()
    const timeout = window.setTimeout(() => {
      if (lastTrackedSearch.current === signature) return
      lastTrackedSearch.current = signature
      void fetch('/api/shop-search-analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ shopCode, query }),
      }).catch(() => undefined)
    }, 900)
    return () => window.clearTimeout(timeout)
  }, [searchTerm, shopCode, filtered.length])

  const grouped = new Map<string, Map<string, ShopBrowserProduct[]>>()
  for (const product of filtered) {
    const groupMap = grouped.get(product.group) ?? new Map<string, ShopBrowserProduct[]>()
    const brandName = product.brand?.trim() || 'Other products'
    const items = groupMap.get(brandName) ?? []
    items.push(product)
    groupMap.set(brandName, items)
    grouped.set(product.group, groupMap)
  }
  const activeFilters = Number(Boolean(group)) + Number(Boolean(brand)) + Number(priceActive) + Object.values(attributes).filter(Boolean).length
  const hasUsefulFilters = groups.length > 1 || brands.length > 1 || filterableAttributes.length > 0 || (priced.length > 1 && ceiling > floor)

  function clearFilters() {
    setSearchTerm('')
    setGroup('')
    setBrand('')
    setMinPrice(floor)
    setMaxPrice(ceiling)
    setPriceActive(false)
    setAttributes({})
  }

  const contactQuery = normalizeShopSearchQuery(searchTerm)
  const contactHref = shopCode && contactQuery
    ? '/api/shop-search-contact?shopCode=' + encodeURIComponent(shopCode) + '&query=' + encodeURIComponent(contactQuery)
    : null

  return (
    <div className="space-y-3">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="shop-product-search" className="text-sm font-semibold">Search this shop</label>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{filtered.length} of {products.length}</span>
        </div>
        <input
          id="shop-product-search"
          type="search"
          list="shop-product-search-suggestions"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Product name, type or detail"
          autoComplete="off"
          className="min-h-10 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <datalist id="shop-product-search-suggestions">
          {searchSuggestions.map(({ product }) => <option key={product.id} value={product.title} />)}
        </datalist>
        {hasUsefulFilters ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {groups.length > 1 ? (
              <label className="space-y-1 text-xs text-muted-foreground">
                Product type
                <select value={group} onChange={(event) => { setGroup(event.target.value); setAttributes({}) }} className="min-h-10 w-full rounded-md border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">All types</option>
                  {groups.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            ) : null}
            {brands.length > 1 ? (
              <label className="space-y-1 text-xs text-muted-foreground">
                Brand
                <select value={brand} onChange={(event) => { setBrand(event.target.value); setAttributes({}) }} className="min-h-10 w-full rounded-md border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">All brands</option>
                  {brands.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            ) : null}
            {filterableAttributes.map((item) => (
              <label key={item.key} className="space-y-1 text-xs text-muted-foreground">
                {item.label}
                <select value={attributes[item.key] ?? ''} onChange={(event) => setAttributes((current) => ({ ...current, [item.key]: event.target.value }))} className="min-h-10 w-full rounded-md border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">Any {item.label.toLowerCase()}</option>
                  {item.options.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            ))}
            {priced.length > 1 && ceiling > floor ? (
              <div className="col-span-2 space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={priceActive} onChange={(event) => setPriceActive(event.target.checked)} className="size-4 accent-primary" />
                    Filter by price
                  </label>
                  <span className="text-xs text-muted-foreground">{money(minPrice, products.find((p) => p.price !== null)?.currency ?? 'UGX')} - {money(maxPrice, products.find((p) => p.price !== null)?.currency ?? 'UGX')}</span>
                </div>
                {priceActive ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-xs text-muted-foreground">Minimum
                      <input type="number" min={floor} max={maxPrice} value={minPrice} onChange={(event) => setMinPrice(Math.min(maxPrice, Math.max(floor, Number(event.target.value) || 0)))} className="min-h-10 w-full rounded-md border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </label>
                    <label className="space-y-1 text-xs text-muted-foreground">Maximum
                      <input type="number" min={minPrice} max={ceiling} value={maxPrice} onChange={(event) => setMaxPrice(Math.max(minPrice, Math.min(ceiling, Number(event.target.value) || 0)))} className="min-h-10 w-full rounded-md border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </label>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {activeFilters > 0 || searchTerm ? (
          <button type="button" onClick={clearFilters} className="text-xs font-medium text-primary underline underline-offset-2">Clear search and filters</button>
        ) : null}
      </div>

      {filtered.length ? (
        [...grouped.entries()].map(([type, brandGroups]) => (
          <section key={type} className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">{type}</h3>
              <span className="text-xs text-muted-foreground">{[...brandGroups.values()].reduce((count, items) => count + items.length, 0)} products</span>
            </div>
            {[...brandGroups.entries()].map(([brandName, items]) => (
              <div key={brandName} className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{brandName}{brandName !== 'Other products' && items.some((item) => item.model) ? ' · ' + [...new Set(items.map((item) => item.model).filter(Boolean))].join(', ') : ''}</h4>
                <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
                  {items.map((product) => {
                    const highlights = Object.entries(product.attributes ?? {})
                      .filter(([key, value]) => key !== 'brand' && key !== 'model' && value !== '' && value !== null && value !== undefined)
                      .slice(0, 2)
                    const details = [
                      product.model,
                      ...highlights.map(([key, value]) => key.replace(/([A-Z])/g, ' $1') + ': ' + String(value)),
                    ].filter(Boolean).join(' · ')
                    return (
                      <DiscoveryProductCard
                        key={product.id}
                        href={product.href}
                        title={product.title}
                        category="other"
                        placeholderTitle={type}
                        photo={product.photo}
                        details={details || undefined}
                        price={product.priceLabel}
                        meta={product.place}
                      />
                    )
                  })}
                </div>
              </div>
            ))}
          </section>
        ))
      ) : (
        <div className="space-y-3 py-4">
          <p className="text-sm text-muted-foreground">{noExactShopMatch ? 'No exact match in this shop.' : searchTerm.trim() ? 'No products match these filters.' : 'No products match these filters.'}</p>
          {alternatives.length ? (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Similar products in this shop</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {alternatives.map((product) => (
                  <DiscoveryProductCard
                    key={product.id}
                    href={product.href}
                    title={product.title}
                    category="other"
                    placeholderTitle={product.group}
                    photo={product.photo}
                    price={product.priceLabel}
                    meta={product.place}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {contactHref && canContactShop && noExactShopMatch ? (
            <a href={contactHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
              Ask this shop about “{searchTerm.trim().slice(0, 80)}”
            </a>
          ) : null}
        </div>
      )}
    </div>
  )
}
