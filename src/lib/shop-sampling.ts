import { categoryLabel } from '@/lib/constants'

export interface ShopCategoryEntry {
  id: string
  category: string | null
}

export function shopCategoryLabel(category: string | null): string {
  if (!category) return 'Local shops'
  const labels: Record<string, string> = {
    'textiles-clothing': 'Fashion & shoes',
    electronics: 'Electronics',
    'beauty-personal-care': 'Beauty',
    'home-kitchen': 'Home & living',
    'household-essentials': 'Home essentials',
    'hardware-building': 'Hardware',
    'food-groceries': 'Food & groceries',
  }
  return labels[category] ?? categoryLabel(category)
}

/** Kampala-local rotation seed so shop samples refresh without random page jitter. */
export function getShopShuffleSeed(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function stableHash(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** Return a deterministic shuffled sample; the source list is never mutated. */
export function sampleShops<T extends ShopCategoryEntry>(
  shops: readonly T[],
  limit: number,
  seed: string,
): T[] {
  const count = Math.max(0, Math.trunc(limit))
  return [...shops]
    .sort((a, b) =>
      stableHash(`${seed}:${a.id}`) - stableHash(`${seed}:${b.id}`)
      || a.id.localeCompare(b.id),
    )
    .slice(0, count)
}

export function groupShopsByCategory<T extends ShopCategoryEntry>(
  shops: readonly T[],
): Array<{ key: string; label: string; shops: T[] }> {
  const groups = new Map<string, { key: string; label: string; shops: T[] }>()
  for (const shop of shops) {
    const key = shop.category || 'local'
    const group = groups.get(key)
    if (group) group.shops.push(shop)
    else groups.set(key, { key, label: shopCategoryLabel(shop.category), shops: [shop] })
  }
  // Preserve the caller's category priority (including buyer preferences).
  return [...groups.values()]
}
