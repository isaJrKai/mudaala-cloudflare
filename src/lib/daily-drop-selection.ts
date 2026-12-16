export interface DailyDropCandidate {
  id: string
  userId: string
  category: string
  publishedAt: Date
}

export interface DailyDropSelectionOptions {
  dayKey: string
  now?: Date
  freshnessDays?: number
  minimumShops?: number
  limit?: number
}

const DEFAULT_FRESHNESS_DAYS = 14
const DEFAULT_MINIMUM_SHOPS = 3
const DEFAULT_LIMIT = 6

function dayOrdinal(dayKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null
  const timestamp = Date.parse(dayKey + 'T00:00:00.000Z')
  if (!Number.isFinite(timestamp)) return null
  const date = new Date(timestamp)
  if (date.toISOString().slice(0, 10) !== dayKey) return null
  return Math.floor(timestamp / 86_400_000)
}

// Stable across runtimes; never uses Math.random or an account/session key.
function stableHash(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function compareCandidate(a: DailyDropCandidate, b: DailyDropCandidate): number {
  return b.publishedAt.getTime() - a.publishedAt.getTime() || a.id.localeCompare(b.id)
}

/**
 * Select a small daily set from already-public, already-eligible offers.
 *
 * This helper does not establish listing visibility; callers must query using
 * activePublicOfferWhere and exclude seed data before passing candidates in.
 * It uses no buyer identity, interaction counts, price, stock, or popularity.
 */
export function selectDailyDropCandidates(
  input: readonly DailyDropCandidate[],
  options: DailyDropSelectionOptions,
): DailyDropCandidate[] {
  const ordinal = dayOrdinal(options.dayKey)
  if (ordinal === null) return []

  const now = options.now ?? new Date()
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return []

  const freshnessDays = Math.max(1, Math.min(30, Math.trunc(options.freshnessDays ?? DEFAULT_FRESHNESS_DAYS)))
  const minimumShops = Math.max(2, Math.min(10, Math.trunc(options.minimumShops ?? DEFAULT_MINIMUM_SHOPS)))
  const limit = Math.max(minimumShops, Math.min(12, Math.trunc(options.limit ?? DEFAULT_LIMIT)))
  const earliest = nowMs - freshnessDays * 86_400_000
  const seenIds = new Set<string>()
  const bySeller = new Map<string, DailyDropCandidate[]>()

  for (const candidate of input) {
    if (!candidate.id || !candidate.userId || !candidate.category || seenIds.has(candidate.id)) continue
    const publishedAt = candidate.publishedAt instanceof Date ? candidate.publishedAt.getTime() : Number.NaN
    if (!Number.isFinite(publishedAt) || publishedAt < earliest || publishedAt > nowMs) continue
    seenIds.add(candidate.id)
    const group = bySeller.get(candidate.userId) ?? []
    group.push(candidate)
    bySeller.set(candidate.userId, group)
  }

  if (bySeller.size < minimumShops) return []

  const chosen = [...bySeller.entries()]
    .map(([userId, listings]) => {
      listings.sort(compareCandidate)
      const position = (ordinal + stableHash(userId)) % listings.length
      return {
        sellerKey: userId,
        rotationKey: stableHash(options.dayKey + ':' + userId),
        listing: listings[position],
      }
    })
    .sort((a, b) => a.rotationKey - b.rotationKey || a.sellerKey.localeCompare(b.sellerKey))

  const byCategory = new Map<string, typeof chosen>()
  for (const item of chosen) {
    const category = item.listing.category
    const group = byCategory.get(category) ?? []
    group.push(item)
    byCategory.set(category, group)
  }

  const categories = [...byCategory.keys()].sort((a, b) => a.localeCompare(b))
  if (categories.length > 1) {
    const offset = ordinal % categories.length
    categories.push(...categories.splice(0, offset))
  }

  const output: DailyDropCandidate[] = []
  for (let round = 0; output.length < limit; round += 1) {
    let added = false
    for (const category of categories) {
      const item = byCategory.get(category)?.[round]
      if (!item) continue
      output.push(item.listing)
      added = true
      if (output.length >= limit) break
    }
    if (!added) break
  }
  return output
}
