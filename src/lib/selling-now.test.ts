// Bun runs these tests in CI; its ambient test types are excluded from the Next.js TypeScript build.
// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import {
  diversifySellingNowOffers,
  isSellingNowVisible,
  SELLING_NOW_PRESENCE_TTL_MS,
  SELLING_NOW_REPOST_COOLDOWN_MS,
} from './selling-now'

describe('Selling Now presence', () => {
  it('keeps an offer visible only while its seller lease and hard expiry are valid', () => {
    const now = new Date('2026-12-18T10:00:00.000Z')
    expect(isSellingNowVisible({
      status: 'LIVE',
      activeUntil: new Date(now.getTime() + 1_000),
      expiresAt: new Date(now.getTime() + 60_000),
    }, now)).toBe(true)

    expect(isSellingNowVisible({
      status: 'LIVE',
      activeUntil: new Date(now.getTime() - 1),
      expiresAt: new Date(now.getTime() + 60_000),
    }, now)).toBe(false)

    expect(isSellingNowVisible({
      status: 'PAUSED',
      activeUntil: new Date(now.getTime() + 60_000),
      expiresAt: new Date(now.getTime() + 60_000),
    }, now)).toBe(false)
  })

  it('uses a short lease and a bounded repost cooldown', () => {
    expect(SELLING_NOW_PRESENCE_TTL_MS).toBeGreaterThan(2 * 30_000)
    expect(SELLING_NOW_PRESENCE_TTL_MS).toBeLessThan(2 * 60_000)
    expect(SELLING_NOW_REPOST_COOLDOWN_MS).toBe(5 * 60_000)
  })
})

describe('Selling Now feed diversity', () => {
  it('gives distinct shops the first positions before allowing a second offer', () => {
    const candidates = [
      { id: 'a1', sellerId: 'a' },
      { id: 'a2', sellerId: 'a' },
      { id: 'a3', sellerId: 'a' },
      { id: 'b1', sellerId: 'b' },
      { id: 'c1', sellerId: 'c' },
    ]
    expect(diversifySellingNowOffers(candidates, 4).map((offer) => offer.id))
      .toEqual(['a1', 'b1', 'c1', 'a2'])
  })

  it('never shows more than two offers from one shop in a response', () => {
    const candidates = Array.from({ length: 30 }, (_, index) => ({
      id: String(index),
      sellerId: 'same-shop',
    }))
    expect(diversifySellingNowOffers(candidates, 12)).toHaveLength(2)
  })

  it('returns no offers for a zero-sized page', () => {
    expect(diversifySellingNowOffers([{ sellerId: 'a' }], 0)).toEqual([])
  })
})
