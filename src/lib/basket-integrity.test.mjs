import { describe, expect, it } from 'bun:test'
import {
  basketLineNeedsUpdate,
  failedBasketLineCheck,
  isBasketLinePaymentReady,
  type BasketLineCheck,
  type BasketListingSnapshot,
} from './basket-integrity'

const line = {
  title: 'Beans',
  price: 4500,
  currency: 'UGX',
  unit: 'kg',
}

const inStock: BasketLineCheck = {
  state: 'ACTIVE',
  listing: { ...line, availabilityStatus: 'IN_STOCK' },
}

describe('basket payment integrity', () => {
  it('treats only a verified in-stock listing with matching priced details as payable', () => {
    expect(isBasketLinePaymentReady(line, inStock)).toBe(true)
    expect(isBasketLinePaymentReady(line, { state: 'NOT_ACTIVE' })).toBe(false)
    expect(isBasketLinePaymentReady(line, { state: 'NOT_FOUND' })).toBe(false)
    expect(isBasketLinePaymentReady(line, { state: 'UNVERIFIED' })).toBe(false)
  })

  it('requires seller confirmation for unknown, on-order and out-of-stock items', () => {
    for (const availabilityStatus of ['UNKNOWN', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK'] as const) {
      expect(isBasketLinePaymentReady(line, {
        state: 'ACTIVE',
        listing: { ...line, availabilityStatus },
      })).toBe(false)
    }
  })

  it('does not allow payment when the current price is undisclosed', () => {
    const unpriced: BasketListingSnapshot = {
      ...line,
      price: null,
      availabilityStatus: 'IN_STOCK',
    }
    expect(isBasketLinePaymentReady(line, { state: 'ACTIVE', listing: unpriced })).toBe(false)
  })

  it('detects price, currency, unit and title changes until the buyer accepts them', () => {
    for (const changed of [
      { ...line, price: 5000 },
      { ...line, currency: 'USD' },
      { ...line, unit: 'bag' },
      { ...line, title: 'Beans, 1kg' },
    ]) {
      const check: BasketLineCheck = { state: 'ACTIVE', listing: { ...changed, availabilityStatus: 'IN_STOCK' } }
      expect(basketLineNeedsUpdate(line, check)).toBe(true)
      expect(isBasketLinePaymentReady(line, check)).toBe(false)
    }
  })

  it('distinguishes a missing listing from a failed availability check', () => {
    expect(failedBasketLineCheck(Object.assign(new Error('missing'), { status: 404 }))).toEqual({ state: 'NOT_FOUND' })
    expect(failedBasketLineCheck(Object.assign(new Error('rate limited'), { status: 429 }))).toEqual({ state: 'UNVERIFIED' })
    expect(failedBasketLineCheck(Object.assign(new Error('server error'), { status: 500 }))).toEqual({ state: 'UNVERIFIED' })
    expect(failedBasketLineCheck(new Error('network unavailable'))).toEqual({ state: 'UNVERIFIED' })
  })
})
