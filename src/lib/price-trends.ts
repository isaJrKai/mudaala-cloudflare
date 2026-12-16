// Mudaala - price trends domain service.
//
// PriceSnapshot rows are DERIVED data: the daily cron sweep computes the
// seller-median asking price per (category, unit, currency) from eligible public offers.
// Nothing here invents a number - a median is only recorded when at least
// MIN_SAMPLE independent sellers back it, and each median stays inside one
// currency so "USh 20,000 / kg" can never be averaged with "KSh 500 / kg".

import { db } from '@/lib/db'
import { roundUgxMedian } from '@/lib/money'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { ugandaCalendarDay, ugandaCalendarDayOffset } from '@/lib/listing-analytics'

// Below this many independent sellers a "median" is not a market signal -
// the chart stays empty instead of pretending the market spoke.
export const MIN_SAMPLE = 5

// The Home chart window: the last 7 recorded days. Exported so the
// price-movers read on the route covers exactly the same week.
export const TREND_DAYS = 7

function todayKey(): string {
  return ugandaCalendarDay()
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Record today's medians. Idempotent: upsert on (date, category, unit,
// currency) means the sweep can run repeatedly (and from multiple callers)
// without duplicating rows or inflating counts. OFFER listings only: an
// OFFER's price is what a seller ASKS; a REQUEST's price is what a buyer
// WANTS TO PAY - averaging the two would fabricate a number neither side
// ever quoted.
export async function recordPriceSnapshots(): Promise<number> {
  const now = new Date()
  const where = {
    ...activePublicOfferWhere(now),
    price: { not: null },
    unit: { not: null },
  }
  const groups = new Map<string, {
    category: string
    unit: string
    currency: string
    pricesBySeller: Map<string, number[]>
  }>()

  // Stable primary-key pagination replaces the old unordered 5,000-row cap.
  // Keep only per-seller prices in memory; each merchant contributes one
  // median to a category/unit/currency group, regardless of duplicate offers.
  const pageSize = 500
  let cursor: string | null = null
  while (true) {
    const rows = await db.listing.findMany({
      where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
      select: { id: true, userId: true, category: true, unit: true, currency: true, price: true },
      orderBy: { id: 'asc' },
      take: pageSize,
    })
    for (const row of rows) {
      if (row.price === null || row.unit === null) continue
      const key = `${row.category}|${row.unit}|${row.currency}`
      const group = groups.get(key) ?? {
        category: row.category, unit: row.unit, currency: row.currency,
        pricesBySeller: new Map<string, number[]>(),
      }
      const sellerPrices = group.pricesBySeller.get(row.userId) ?? []
      sellerPrices.push(row.price)
      group.pricesBySeller.set(row.userId, sellerPrices)
      groups.set(key, group)
    }
    if (rows.length < pageSize) break
    cursor = rows[rows.length - 1]!.id
  }

  const date = todayKey()
  let written = 0
  for (const group of groups.values()) {
    const sellerMedians = [...group.pricesBySeller.values()].map((values) => median(values))
    if (sellerMedians.length < MIN_SAMPLE) continue
    // UGX is zero-decimal. Even-sized medians can end in .5; round once at
    // the final aggregate boundary so every persisted price remains a whole shilling.
    const medianPrice = roundUgxMedian(median(sellerMedians))
    const sampleSize = sellerMedians.length
    await db.priceSnapshot.upsert({
      where: {
        date_category_unit_currency: {
          date, category: group.category, unit: group.unit, currency: group.currency,
        },
      },
      create: {
        date, category: group.category, unit: group.unit, currency: group.currency,
        medianPrice, sampleSize,
      },
      update: { medianPrice, sampleSize },
    })
    written++
  }
  return written
}

interface TrendPoint {
  date: string
  medianPrice: number
  sampleSize: number
}

interface TrendSeries {
  category: string
  categoryLabel: string
  unit: string
  currency: string
  points: TrendPoint[]
}

// The category a user cares about most: counted from what they post and what
// they save - the two real signals the product already has.
function topCategories(
  ownListings: { category: string }[],
  savedSearchCategories: (string | null | undefined)[],
  limit = 3,
): string[] {
  const score = new Map<string, number>()
  for (const listing of ownListings) score.set(listing.category, (score.get(listing.category) ?? 0) + 1)
  for (const category of savedSearchCategories) {
    if (category) score.set(category, (score.get(category) ?? 0) + 1)
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([category]) => category)
}

// Pick the (unit, currency) a series should follow for one category.
// Preference 1: the combo the USER actually posts in that category (their own
// active priced listings - the market they personally trade in).
// Preference 2: the combo with the most recorded sample across the window
// (what the market actually speaks in), so saved-search-only categories still
// get a line when data exists.
function pickUnitCurrency(
  userCombos: { unit: string | null; currency: string }[],
  snapshotCombos: { unit: string; currency: string; sample: number }[],
): { unit: string; currency: string } | null {
  const counts = new Map<string, number>()
  for (const combo of userCombos) {
    if (!combo.unit) continue
    const key = `${combo.unit}|${combo.currency}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const availableSnapshotKeys = new Set(snapshotCombos.map((combo) => `${combo.unit}|${combo.currency}`))
  let best: { key: string; count: number } | null = null
  for (const [key, count] of counts) {
    // Prefer the merchant's active offer unit only when the same pair has
    // enough independent-seller snapshots to show an actual series.
    if (!availableSnapshotKeys.has(key)) continue
    if (!best || count > best.count) best = { key, count }
  }
  if (best) {
    const [unit, currency] = best.key.split('|')
    return { unit, currency }
  }
  const topSnapshot = [...snapshotCombos].sort((a, b) => b.sample - a.sample)[0]
  return topSnapshot ? { unit: topSnapshot.unit, currency: topSnapshot.currency } : null
}

// Build the 7-day series for a user's top categories. Categories with no
// qualifying snapshots return an EMPTY points array - the caller decides how
// to present honest absence ("Not enough listings yet").
export async function priceTrendsForUser(params: {
  ownListings: { category: string; unit: string | null; currency: string }[]
  savedSearchCategories: (string | null | undefined)[]
  categoryLabel: (key: string) => string
}): Promise<{ series: TrendSeries[] }> {
  const categories = topCategories(
    params.ownListings.map((l) => ({ category: l.category })),
    params.savedSearchCategories,
  )
  if (categories.length === 0) return { series: [] }

  const sinceKey = ugandaCalendarDayOffset(TREND_DAYS - 1)

  const series: TrendSeries[] = []
  for (const category of categories) {
    const combos = await db.priceSnapshot.groupBy({
      by: ['unit', 'currency'],
      where: { category, date: { gte: sinceKey } },
      _sum: { sampleSize: true },
    })
    const snapshotCombos = combos.map((c) => ({ unit: c.unit, currency: c.currency, sample: c._sum.sampleSize ?? 0 }))
    const chosen = pickUnitCurrency(
      params.ownListings.filter((l) => l.category === category),
      snapshotCombos,
    )
    if (!chosen) continue

    const points = await db.priceSnapshot.findMany({
      where: { category, unit: chosen.unit, currency: chosen.currency, date: { gte: sinceKey } },
      orderBy: { date: 'asc' },
      select: { date: true, medianPrice: true, sampleSize: true },
    })
    // A technically valid snapshot can still be too old to describe the
    // current market. Hide the whole series when the latest observation is
    // more than two Kampala calendar days old; never present stale data as live.
    const latestPoint = points[points.length - 1]
    const isFresh = Boolean(latestPoint && latestPoint.date >= ugandaCalendarDayOffset(2))
    series.push({
      category,
      categoryLabel: params.categoryLabel(category),
      unit: chosen.unit,
      currency: chosen.currency,
      points: isFresh
        ? points.map((p) => ({ date: p.date, medianPrice: p.medianPrice, sampleSize: p.sampleSize }))
        : [],
    })
  }
  return { series }
}
