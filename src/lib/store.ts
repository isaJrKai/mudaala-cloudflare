// Mudaala - client navigation + filter state.
// Views are client-side (the product ships as a single route), synced to the
// URL hash so the browser back button behaves as users expect.

import { create } from 'zustand'
import type { ListingQuery } from '@/lib/validation'

export type ViewName =
  | 'home'
  | 'browse'
  | 'recently-added'
  | 'listing'
  | 'shop'
  | 'member'
  | 'basket'
  | 'publish'
  | 'add'
  | 'edit'
  | 'my-listings'
  | 'saved'
  | 'notifications'
  | 'account'
  | 'settings'
  | 'messages'
  | 'following'
  | 'business'
  | 'records'
  | 'mvps'
  | 'partnerships'
  | 'retailer-programme'

export interface View {
  name: ViewName
  id?: string
}

export interface BrowseFilters {
  q: string
  type: 'any' | 'OFFER' | 'REQUEST'
  category: string
  county: string
  unit: string
  minPrice: string
  maxPrice: string
  // 'nearest' only appears while the buyer's "Near me" position is on.
  sort: 'discovery' | 'newest' | 'price_asc' | 'price_desc' | 'nearest'
  sortExplicit: boolean
  page: number
}

export const DEFAULT_FILTERS: BrowseFilters = {
  q: '',
  type: 'any',
  category: 'any',
  county: 'any',
  unit: 'any',
  minPrice: '',
  maxPrice: '',
  sort: 'discovery',
  sortExplicit: false,
  page: 1,
}

interface AppState {
  view: View
  authOpen: boolean
  filters: BrowseFilters
  navigate: (view: View) => void
  setAuthOpen: (open: boolean) => void
  setFilters: (patch: Partial<BrowseFilters>) => void
  applyQuery: (query: Partial<BrowseFilters>) => void
  resetFilters: () => void
}

export function viewToHash(view: View): string {
  switch (view.name) {
    case 'home':
      return '#/home'
    case 'browse':
      return '#/browse'
    case 'recently-added':
      return view.id ? `#/recently-added/${encodeURIComponent(view.id)}` : '#/recently-added'
    case 'listing':
      return view.id ? `#/listing/${view.id}` : '#/browse'
    case 'shop':
      return view.id ? `#/shop/${view.id}` : '#/browse'
    case 'member':
      return view.id ? `#/member/${encodeURIComponent(view.id)}` : '#/browse'
    case 'basket':
      return '#/basket'
    case 'publish':
      return view.id ? `#/publish/${encodeURIComponent(view.id)}` : '#/publish'
    case 'add':
      return '#/add'
    case 'edit':
      return view.id ? `#/edit/${view.id}` : '#/my-listings'
    case 'my-listings':
      return '#/my-listings'
    case 'saved':
      return '#/saved'
    case 'notifications':
      return view.id === 'merchant' ? '#/notifications/merchant' : '#/notifications'
    case 'account':
      return '#/account'
    case 'settings':
      return '#/settings'
    case 'messages':
      return view.id === 'merchant' ? '#/messages/merchant' : '#/messages'
    case 'following':
      return '#/following'
    case 'business':
      return '#/business'
    case 'records':
      return '#/records'
    case 'mvps':
      return '#/mvps'
    case 'partnerships':
      return view.id === 'discover' ? '#/partnerships/discover' : '#/partnerships'
    case 'retailer-programme':
      return view.id ? `#/retailer-programme/${view.id}` : '#/browse'
  }
}

export function hashToView(hash: string): View {
  const parts = hash.replace(/^#\/?/, '').split('/')
  const [rawName, rawId] = parts
  // Old #/enquiries links remain valid and open the merchant workspace shell.
  const name = rawName === 'enquiries' ? 'messages' : rawName
  const id = rawName === 'enquiries' && !rawId ? 'merchant' : rawId
  const valid: ViewName[] = ['home', 'browse', 'recently-added', 'listing', 'shop', 'member', 'basket', 'publish', 'add', 'edit', 'my-listings', 'saved', 'notifications', 'account', 'settings', 'messages', 'following', 'business', 'records', 'mvps', 'partnerships', 'retailer-programme']
  if (valid.includes(name as ViewName)) {
    if ((name === 'listing' || name === 'edit' || name === 'shop' || name === 'member' || name === 'retailer-programme') && !id) return { name: 'browse' }
    if ((name === 'recently-added' || name === 'publish') && id) {
      try {
        return { name: name as ViewName, id: decodeURIComponent(id) }
      } catch {
        return { name: 'browse' }
      }
    }
    return { name: name as ViewName, id }
  }
  return { name: 'browse' }
}

export const useAppStore = create<AppState>((set) => ({
  view: { name: 'browse' },
  authOpen: false,
  filters: { ...DEFAULT_FILTERS },
  navigate: (view) => {
    if (typeof window !== 'undefined') {
      window.location.hash = viewToHash(view)
      window.scrollTo({ top: 0 })
    }
    set({ view })
  },
  setAuthOpen: (open) => set({ authOpen: open }),
  setFilters: (patch) => set((s) => ({
    filters: {
      ...s.filters,
      ...patch,
      sortExplicit: patch.sortExplicit ?? (Object.prototype.hasOwnProperty.call(patch, 'sort') ? true : s.filters.sortExplicit),
      ...(patch.page === undefined ? { page: 1 } : {}),
    },
  })),
  applyQuery: (query) => set((s) => ({
    filters: {
      ...s.filters,
      ...query,
      sortExplicit: query.sort !== undefined ? true : (query.sortExplicit ?? s.filters.sortExplicit),
      page: 1,
    },
  })),
  resetFilters: () => set({ filters: { ...DEFAULT_FILTERS } }),
}))

// Build the API query string from browse filters.
export function filtersToQuery(f: BrowseFilters): string {
  const params = new URLSearchParams()
  if (f.q.trim()) params.set('q', f.q.trim())
  if (f.type !== 'any') params.set('type', f.type)
  if (f.category !== 'any') params.set('category', f.category)
  if (f.county !== 'any') params.set('county', f.county)
  if (f.unit !== 'any') params.set('unit', f.unit)
  if (f.minPrice.trim() !== '') params.set('minPrice', f.minPrice)
  if (f.maxPrice.trim() !== '') params.set('maxPrice', f.maxPrice)
  if (f.sortExplicit || f.sort !== 'discovery') params.set('sort', f.sort)
  params.set('page', String(f.page))
  return params.toString()
}

// Human-readable summary of a saved-search query (from stored queryJson).
export function describeQuery(q: Partial<ListingQuery>): string {
  const bits: string[] = []
  if (q.type) bits.push(q.type === 'OFFER' ? 'Offers' : 'Requests')
  if (q.q) bits.push(`"${q.q}"`)
  if (q.category) bits.push(q.category.replace(/-/g, ' '))
  if (q.county) bits.push(q.county)
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    if (q.minPrice !== undefined && q.maxPrice !== undefined) {
      bits.push(`${q.minPrice} to ${q.maxPrice}`)
    } else if (q.minPrice !== undefined) {
      bits.push(`from ${q.minPrice}`)
    } else {
      bits.push(`up to ${q.maxPrice}`)
    }
  }
  return bits.length > 0 ? bits.join(' · ') : 'Everything'
}
