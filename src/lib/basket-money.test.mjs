import { describe, expect, test } from 'bun:test'
import { basketSubtotal } from './basket.ts'

describe('basket whole-UGX estimates', () => {
  test('rounds each measured line once before summing the basket', () => {
    const result = basketSubtotal([
      { title: 'Maize', price: 1001, currency: 'UGX', unit: 'kg', qty: 1.001 },
      { title: 'Milk', price: 1000, currency: 'UGX', unit: 'litre', qty: 0.5 },
    ])
    expect(result).toEqual({ amount: 1502, currency: 'UGX' })
  })

  test('does not treat an unknown price as zero or mix currencies', () => {
    expect(basketSubtotal([
      { title: 'Ask seller', price: null, currency: 'UGX', unit: 'piece', qty: 1 },
    ])).toBeNull()
    expect(basketSubtotal([
      { title: 'Known', price: 1000, currency: 'UGX', unit: 'piece', qty: 1 },
      { title: 'Other currency', price: 2000, currency: 'USD', unit: 'piece', qty: 1 },
    ])).toBeNull()
  })

  test('rejects fractional countable quantities from restored or stale lines', () => {
    expect(basketSubtotal([
      { title: 'Egg', price: 1000, currency: 'UGX', unit: 'piece', qty: 1.5 },
    ])).toBeNull()
  })
})
