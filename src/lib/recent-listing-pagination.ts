import { decodeCursor, encodeCursor } from '@/lib/pagination'

export interface RecentListingPosition {
  publishedAt: string
  id: string
}

export interface RecentListingsCursor {
  /** Last district listing returned; null before the local stream starts. */
  local: RecentListingPosition | null
  /** Last nationwide listing returned after excluding the selected district. */
  nationwide: RecentListingPosition | null
  /** True once the selected district has been exhausted. */
  localDone: boolean
}

const EMPTY = '~'

export function encodeRecentListingsCursor(cursor: RecentListingsCursor): string {
  return encodeCursor([
    cursor.local?.publishedAt ?? EMPTY,
    cursor.local?.id ?? EMPTY,
    cursor.nationwide?.publishedAt ?? EMPTY,
    cursor.nationwide?.id ?? EMPTY,
    cursor.localDone ? '1' : '0',
  ])
}

export function decodeRecentListingsCursor(value: string): RecentListingsCursor | null {
  const parts = decodeCursor(value, 5)
  if (!parts || (parts[4] !== '0' && parts[4] !== '1')) return null

  const position = (date: string, id: string): RecentListingPosition | null | undefined => {
    if (date === EMPTY && id === EMPTY) return null
    if (date === EMPTY || id === EMPTY || id.length > 128) return undefined
    const timestamp = Date.parse(date)
    if (!Number.isFinite(timestamp)) return undefined
    return { publishedAt: new Date(timestamp).toISOString(), id }
  }

  const local = position(parts[0], parts[1])
  const nationwide = position(parts[2], parts[3])
  if (local === undefined || nationwide === undefined) return null

  return { local, nationwide, localDone: parts[4] === '1' }
}

/** Keyset predicate matching ORDER BY publishedAt DESC, id DESC. */
export function afterRecentListingCursor(position: RecentListingPosition) {
  const publishedAt = new Date(position.publishedAt)
  return {
    OR: [
      { publishedAt: { lt: publishedAt } },
      { publishedAt, id: { lt: position.id } },
    ],
  }
}
