// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { selectDailyDropCandidates } from './daily-drop-selection'

const now = new Date('2026-12-16T06:00:00.000Z')
const candidate = (id, userId, category = 'electronics', hoursAgo = 2) => ({
  id,
  userId,
  category,
  publishedAt: new Date(now.getTime() - hoursAgo * 60 * 60 * 1000),
})

describe('Daily Drop selection', () => {
  it('hides the shelf when fewer than three independent shops qualify', () => {
    const rows = [
      candidate('a1', 'shop-a'),
      candidate('a2', 'shop-a'),
      candidate('b1', 'shop-b', 'fashion'),
    ]
    expect(selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now })).toEqual([])
  })

  it('excludes stale, future, invalid and duplicate listing candidates', () => {
    const rows = [
      candidate('a', 'shop-a', 'electronics', 2),
      candidate('b', 'shop-b', 'fashion', 24),
      candidate('c', 'shop-c', 'produce', 24 * 15),
      candidate('d', 'shop-d', 'produce', -1),
      candidate('a', 'shop-e', 'produce', 1),
      { id: 'e', userId: 'shop-e', category: 'produce', publishedAt: new Date(Number.NaN) },
    ]
    expect(selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now })).toEqual([])
  })

  it('returns at most one real product per shop and rotates across categories', () => {
    const rows = [
      candidate('a1', 'shop-a', 'electronics', 1),
      candidate('a2', 'shop-a', 'electronics', 2),
      candidate('b1', 'shop-b', 'fashion', 3),
      candidate('c1', 'shop-c', 'produce', 4),
      candidate('d1', 'shop-d', 'electronics', 5),
      candidate('e1', 'shop-e', 'fashion', 6),
    ]
    const selected = selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now, limit: 6 })
    expect(selected).toHaveLength(5)
    expect(new Set(selected.map((item) => item.userId)).size).toBe(selected.length)
    expect(new Set(selected.map((item) => item.category))).toEqual(new Set(['electronics', 'fashion', 'produce']))
  })

  it('is deterministic for the same Kampala day and changes a seller product on the next day', () => {
    const rows = [
      candidate('a1', 'shop-a', 'electronics', 1),
      candidate('a2', 'shop-a', 'electronics', 2),
      candidate('b1', 'shop-b', 'fashion', 3),
      candidate('c1', 'shop-c', 'produce', 4),
    ]
    const first = selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now })
    const repeated = selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now })
    const nextDay = selectDailyDropCandidates(rows, { dayKey: '2026-12-17', now })
    expect(first.map((item) => item.id)).toEqual(repeated.map((item) => item.id))
    expect(first.find((item) => item.userId === 'shop-a')?.id).not.toBe(nextDay.find((item) => item.userId === 'shop-a')?.id)
  })

  it('rejects invalid calendar days and applies the hard six-item default limit', () => {
    const rows = Array.from({ length: 10 }, (_, index) => candidate(
      'listing-' + index, 'shop-' + index, index % 2 ? 'fashion' : 'electronics', index,
    ))
    expect(selectDailyDropCandidates(rows, { dayKey: '2026-02-30', now })).toEqual([])
    expect(selectDailyDropCandidates(rows, { dayKey: '2026-12-16', now })).toHaveLength(6)
  })
})
