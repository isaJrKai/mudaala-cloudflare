import { describe, expect, it } from 'bun:test'
import { pickMovers } from './price-movers'

const label = (key) => key

describe('market price mover evidence', () => {
  it('does not calculate a percentage move from a zero baseline', () => {
    const movers = pickMovers([
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-16', medianPrice: 0, sampleSize: 8 },
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-23', medianPrice: 5000, sampleSize: 8 },
    ], label)
    expect(movers).toEqual([])
  })

  it('accepts a meaningful change backed by independent sellers at both ends', () => {
    const movers = pickMovers([
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-16', medianPrice: 1000, sampleSize: 8 },
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-23', medianPrice: 1200, sampleSize: 8 },
    ], label)
    expect(movers).toHaveLength(1)
    expect(movers[0]?.pct).toBe(20)
  })

  it('rejects endpoint medians below the independent-seller minimum', () => {
    const movers = pickMovers([
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-16', medianPrice: 1000, sampleSize: 4 },
      { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-23', medianPrice: 1200, sampleSize: 8 },
    ], label)
    expect(movers).toEqual([])
  })
})

it('hides movers whose latest observation is stale', () => {
  const movers = pickMovers([
    { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-16', medianPrice: 1000, sampleSize: 8 },
    { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-23', medianPrice: 1200, sampleSize: 8 },
  ], label, '2026-11-24')
  expect(movers).toEqual([])
})

it('keeps movers when the latest observation meets the freshness cutoff', () => {
  const movers = pickMovers([
    { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-16', medianPrice: 1000, sampleSize: 8 },
    { category: 'produce', unit: 'kg', currency: 'UGX', date: '2026-11-23', medianPrice: 1200, sampleSize: 8 },
  ], label, '2026-11-23')
  expect(movers).toHaveLength(1)
})
