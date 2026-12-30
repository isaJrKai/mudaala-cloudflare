import { describe, expect, it } from 'bun:test'
import {
  compareMeasuredQuantities,
  isExplicitlyMeasuredUnit,
  normalizeMeasuredQuantityToBase,
} from './catalogue-units.ts'

describe('explicit catalogue unit comparability', () => {
  it('normalises mass exactly across gram, kilogram and tonne', () => {
    expect(compareMeasuredQuantities(
      { quantity: '1.25', unit: 'kg' },
      { quantity: '1250', unit: 'gram' },
    )).toBe(0)

    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'tonne' },
      { quantity: '1000000', unit: 'gram' },
    )).toBe(0)
  })

  it('normalises liquid volume and cubic metres only through exact factors', () => {
    expect(compareMeasuredQuantities(
      { quantity: '0.75', unit: 'litre' },
      { quantity: '750', unit: 'ml' },
    )).toBe(0)

    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'cubic-metre' },
      { quantity: '1000000', unit: 'ml' },
    )).toBe(0)
  })

  it('uses exact length ratios without floating-point rounding', () => {
    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'yard' },
      { quantity: '36', unit: 'inch' },
    )).toBe(0)

    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'metre' },
      { quantity: '1', unit: 'yard' },
    )).toBe(1)
  })

  it('compares only within the same physical dimension', () => {
    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'kg' },
      { quantity: '1', unit: 'litre' },
    )).toBeNull()
  })

  it('does not infer conversions for packs, pieces or seller containers', () => {
    for (const unit of ['piece', 'pair', 'pack', 'carton', 'bag', 'sack', 'crate', 'bottle', 'jerrycan', 'gallon', 'custom-unit']) {
      expect(isExplicitlyMeasuredUnit(unit)).toBe(false)
      expect(normalizeMeasuredQuantityToBase('1', unit)).toBeNull()
    }

    expect(compareMeasuredQuantities(
      { quantity: '1', unit: 'bag' },
      { quantity: '50', unit: 'kg' },
    )).toBeNull()
  })

  it('respects the existing unit precision policy and rejects invalid quantities', () => {
    expect(normalizeMeasuredQuantityToBase('1.0001', 'kg')).toBeNull()
    expect(normalizeMeasuredQuantityToBase('1.5', 'gram')).toBeNull()
    expect(normalizeMeasuredQuantityToBase('0', 'kg')).toBeNull()
    expect(normalizeMeasuredQuantityToBase('-1', 'kg')).toBeNull()
  })

  it('supports same-unit comparisons for square metres', () => {
    expect(compareMeasuredQuantities(
      { quantity: '25', unit: 'square-metre' },
      { quantity: '30', unit: 'square-metre' },
    )).toBe(-1)
  })
})
