import { describe, expect, it } from 'bun:test'
import {
  effectiveVariantAvailabilityStatus,
  trackedStockAvailabilityStatus,
} from './catalogue-inventory.ts'

describe('tracked catalogue inventory status', () => {
  it('maps positive stock to in stock and zero stock to out of stock', () => {
    expect(trackedStockAvailabilityStatus('0.001')).toBe('IN_STOCK')
    expect(trackedStockAvailabilityStatus('1.250')).toBe('IN_STOCK')
    expect(trackedStockAvailabilityStatus('0')).toBe('OUT_OF_STOCK')
    expect(trackedStockAvailabilityStatus('0.000')).toBe('OUT_OF_STOCK')
  })

  it('does not infer availability from invalid, missing or negative stock', () => {
    expect(trackedStockAvailabilityStatus(null)).toBe('UNKNOWN')
    expect(trackedStockAvailabilityStatus(undefined)).toBe('UNKNOWN')
    expect(trackedStockAvailabilityStatus('not-a-number')).toBe('UNKNOWN')
    expect(trackedStockAvailabilityStatus('-1')).toBe('UNKNOWN')
  })

  it('derives each tracked variant from its own exact stock quantity', () => {
    expect(effectiveVariantAvailabilityStatus({
      trackInventory: true, stockQuantity: 4, reportedStatus: 'OUT_OF_STOCK',
    })).toBe('IN_STOCK')
    expect(effectiveVariantAvailabilityStatus({
      trackInventory: true, stockQuantity: 0, reportedStatus: 'IN_STOCK',
    })).toBe('OUT_OF_STOCK')
    expect(effectiveVariantAvailabilityStatus({
      trackInventory: true, stockQuantity: null, reportedStatus: 'IN_STOCK',
    })).toBe('UNKNOWN')
  })

  it('keeps manual variant availability only when tracking is disabled', () => {
    expect(effectiveVariantAvailabilityStatus({
      trackInventory: false, stockQuantity: 0, reportedStatus: 'AVAILABLE_ON_ORDER',
    })).toBe('AVAILABLE_ON_ORDER')
    expect(effectiveVariantAvailabilityStatus({
      trackInventory: false, stockQuantity: 10, reportedStatus: 'UNKNOWN',
    })).toBe('UNKNOWN')
  })
})
