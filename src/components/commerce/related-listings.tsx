'use client'

import { useEffect, useState } from 'react'
import { apiGet } from '@/lib/client'
import { categoryLabel, unitLabel } from '@/lib/constants'
import { formatPrice } from '@/lib/format'
import { listingThumbnailUrl } from '@/lib/image'
import { PlaceholderTile } from './placeholder-tile'
import { Skeleton } from '@/components/ui/skeleton'
import { CATEGORIES } from '@/lib/constants'
import { preferredCategoryFromInterests, GUEST_CATEGORY_INTEREST_KEY, type CategoryInterestRecord } from '@/lib/category-interest'

interface RecommendationItem {
  id: string
  title: string
  description: string
  category: string
  price: number | null
  currency: string
  unit: string | null
  county: string
  area: string | null
  photos: string[]
  publishedAt: string
  reason: string
}

function validPreferenceRecords(value: unknown): CategoryInterestRecord[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is CategoryInterestRecord =>
    item !== null &&
    typeof item === 'object' &&
    typeof item.category === 'string' &&
    CATEGORIES.some((category) => category.key === item.category) &&
    typeof item.score === 'number' &&
    Number.isFinite(item.score) &&
    typeof item.lastSelectedAt === 'string',
  )
}

function guestPreferenceRecords(): CategoryInterestRecord[] {
  try {
    return validPreferenceRecords(JSON.parse(localStorage.getItem(GUEST_CATEGORY_INTEREST_KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function RelatedListings({
  listingId,
  linkPrefix = '/#/listing/',
}: {
  listingId: string
  /** Public ad pages use /l/{id}; the in-app view uses the hash route. */
  linkPrefix?: string
}) {
  const [items, setItems] = useState<RecommendationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [preferredCategory, setPreferredCategory] = useState<string | null>(null)

  // This component also renders on the standalone public listing page, outside
  // QueryClientProvider. Read the same private endpoint directly; only use
  // guest-local preference storage when the server explicitly says anonymous.
  useEffect(() => {
    let active = true
    const loadPreference = async () => {
      try {
        const response = await fetch('/api/category-preferences', {
          credentials: 'same-origin',
          cache: 'no-store',
        })
        if (response.ok) {
          const payload = await response.json() as { interests?: unknown }
          if (active) setPreferredCategory(preferredCategoryFromInterests(validPreferenceRecords(payload.interests)))
          return
        }
        if (response.status !== 401) return
        if (active) setPreferredCategory(preferredCategoryFromInterests(guestPreferenceRecords()))
      } catch {
        // A failed preference read never blocks public recommendation cards.
      }
    }
    void loadPreference()
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    // Defer the reset out of the effect's synchronous body. This component
    // also renders on the standalone public listing page, outside the app's
    // React Query provider, so keep this fetch provider-independent.
    queueMicrotask(() => {
      if (active) {
        setLoading(true)
        setItems([])
      }
    })
    apiGet<{ items: RecommendationItem[] }>(`/api/listings/${listingId}/recommendations`)
      .then((response) => {
        if (active) setItems(response.items)
      })
      .catch(() => {
        if (active) setItems([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [listingId])

  if (loading) {
    return (
      <section aria-label="Finding related products" className="space-y-3">
        <Skeleton className="h-6 w-44" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="aspect-[4/3] w-full rounded-md" />)}
        </div>
      </section>
    )
  }

  // No weak filler: if the live catalogue has no genuinely related items,
  // the section stays absent rather than pretending unrelated stock fits.
  if (items.length === 0) return null

  return (
    <section aria-label="You may also like" className="space-y-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight">You may also like</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Matched by product details, style, price and category, not category alone.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
        {items.map((item) => {
          const photo = item.photos[0]
          const thumbnail = photo ? listingThumbnailUrl(photo) : null
          const location = [item.area, item.county].filter(Boolean).join(', ')
          return (
            <a
              key={item.id}
              href={`${linkPrefix}${item.id}`}
              className="group min-w-0 overflow-hidden rounded-md bg-transparent transition-colors hover:bg-secondary/25"
              aria-label={`View ${item.title}, ${formatPrice(item.price, item.unit ? unitLabel(item.unit) : null, item.currency)}`}
            >
              <div className="aspect-[4/3] overflow-hidden bg-muted">
                {thumbnail && photo ? (
                  <img
                    src={thumbnail}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    onError={(event) => {
                      if (event.currentTarget.src.includes('.thumb.webp')) event.currentTarget.src = photo
                    }}
                  />
                ) : (
                  <PlaceholderTile category={item.category} className="size-full" />
                )}
              </div>
              <div className="space-y-1 px-1 pb-1 pt-2">
                <p className="line-clamp-2 min-h-[2.75em] text-[12px] font-semibold leading-snug sm:text-[13px]">{item.title}</p>
                <p className="text-xs text-muted-foreground">{categoryLabel(item.category)}</p>
                <p className="text-sm font-bold text-primary tabular-nums">
                  {formatPrice(item.price, item.unit ? unitLabel(item.unit) : null, item.currency)}
                </p>
                <p className="line-clamp-1 text-xs text-muted-foreground">{location}</p>
                <p className="pt-1 text-[11px] font-medium text-emerald-800">
                  {preferredCategory === item.category
                    ? `Because you explored ${categoryLabel(item.category)}`
                    : item.reason}
                </p>
              </div>
            </a>
          )
        })}
      </div>
    </section>
  )
}
