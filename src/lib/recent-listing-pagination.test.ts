// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import {
  afterRecentListingCursor,
  decodeRecentListingsCursor,
  encodeRecentListingsCursor,
} from './recent-listing-pagination'

describe('recently added keyset pagination', () => {
  it('round-trips both feed positions and local completion state', () => {
    const cursor = {
      local: { publishedAt: '2026-11-25T10:00:00.000Z', id: 'listing-local' },
      nationwide: { publishedAt: '2026-11-24T08:00:00.000Z', id: 'listing-national' },
      localDone: true,
    }
    expect(decodeRecentListingsCursor(encodeRecentListingsCursor(cursor))).toEqual(cursor)
  })

  it('preserves an unfinished local stream before nationwide results', () => {
    const cursor = {
      local: { publishedAt: '2026-11-25T10:00:00.000Z', id: 'listing-local' },
      nationwide: null,
      localDone: false,
    }
    expect(decodeRecentListingsCursor(encodeRecentListingsCursor(cursor))).toEqual(cursor)
  })

  it('rejects malformed cursor values', () => {
    expect(decodeRecentListingsCursor('not-a-cursor')).toBeNull()
    expect(decodeRecentListingsCursor('')).toBeNull()
  })

  it('uses publishedAt first and id as a deterministic same-time tie-breaker', () => {
    const where = afterRecentListingCursor({
      publishedAt: '2026-11-25T10:00:00.000Z',
      id: 'listing-100',
    })
    expect(where.OR[0].publishedAt.lt.toISOString()).toBe('2026-11-25T10:00:00.000Z')
    expect(where.OR[1].id.lt).toBe('listing-100')
    expect(where.OR[1].publishedAt.toISOString()).toBe('2026-11-25T10:00:00.000Z')
  })
})
