import { describe, expect, test } from 'bun:test'
import { canonicalDecimal, divideHalfUp, formatScaledInteger, roundLineTotalWhole, toScaledInteger } from './exact-decimal'
import { isQuantityAllowedForUnit, quantityScaleForUnit, quantityStepForUnit, stepQuantityForUnit } from './quantity-policy'

describe('exact decimal parsing', () => {
  test('accepts valid two- and three-place decimals without binary float equality', () => {
    expect(toScaledInteger(0.29, 2)).toBe(29n)
    expect(toScaledInteger(1.001, 3)).toBe(1001n)
    expect(canonicalDecimal('0.2900', 2)).toBe('0.29')
    expect(canonicalDecimal('1.001', 3)).toBe('1.001')
  })

  test('rejects non-zero excess precision instead of silently rounding', () => {
    expect(toScaledInteger('1.0001', 3)).toBeNull()
    expect(toScaledInteger('0.291', 2)).toBeNull()
    expect(toScaledInteger('12.3456', 3)).toBeNull()
  })

  test('handles exponent notation and integer values', () => {
    expect(toScaledInteger('1.25e2', 0)).toBe(125n)
    expect(toScaledInteger('2.5e-1', 3)).toBe(250n)
    expect(toScaledInteger('1000', 0)).toBe(1000n)
  })

  test('rejects invalid and non-finite values', () => {
    expect(toScaledInteger(Number.NaN, 2)).toBeNull()
    expect(toScaledInteger(Number.POSITIVE_INFINITY, 2)).toBeNull()
    expect(toScaledInteger('not-a-number', 2)).toBeNull()
    expect(toScaledInteger('1.2.3', 2)).toBeNull()
  })

  test('formats scaled values without floating point conversion', () => {
    expect(formatScaledInteger(29n, 2)).toBe('0.29')
    expect(formatScaledInteger(1001n, 3)).toBe('1.001')
    expect(formatScaledInteger(-125n, 2)).toBe('-1.25')
  })
})

describe('exact commercial rounding', () => {
  test('rounds non-negative line extensions half-up to whole currency units', () => {
    expect(roundLineTotalWhole(1001n, 1000n)).toBe(1001n)
    expect(roundLineTotalWhole(1001n, 14900n)).toBe(14915n)
    expect(roundLineTotalWhole(1000n, 1001n)).toBe(1001n)
    expect(roundLineTotalWhole(500n, 1n)).toBe(1n, 'exact half-shilling rounds up')
    expect(roundLineTotalWhole(1499n, 1n)).toBe(1n, 'less than half a shilling rounds down')
    expect(roundLineTotalWhole(1500n, 1n)).toBe(2n, 'one and a half shillings rounds up')
  })

  test('rounds ratios half-up without binary floating point', () => {
    expect(divideHalfUp(1245n, 100n)).toBe(12n)
    expect(divideHalfUp(1250n, 100n)).toBe(13n)
    expect(divideHalfUp(-1250n, 100n)).toBe(-13n)
  })
})

describe('unit quantity policy', () => {
  test('countable units accept whole quantities only', () => {
    expect(isQuantityAllowedForUnit(2, 'piece')).toBe(true)
    expect(isQuantityAllowedForUnit(1.5, 'piece')).toBe(false)
    expect(isQuantityAllowedForUnit('6', 'carton')).toBe(true)
    expect(isQuantityAllowedForUnit('6.5', 'carton')).toBe(false)
  })

  test('measured units accept up to three decimal places', () => {
    expect(isQuantityAllowedForUnit(1.001, 'kg')).toBe(true)
    expect(isQuantityAllowedForUnit('1.0001', 'kg')).toBe(false)
    expect(isQuantityAllowedForUnit('0.125', 'litre')).toBe(true)
    expect(quantityScaleForUnit('metre')).toBe(3)
    expect(quantityStepForUnit('kg')).toBe('0.001')
    expect(quantityStepForUnit('tonne')).toBe('0.001')
    expect(quantityStepForUnit('litre')).toBe('0.001')
    expect(quantityStepForUnit('gallon')).toBe('1')
    expect(quantityStepForUnit('yard')).toBe('1')
    expect(isQuantityAllowedForUnit(1.5, 'gallon')).toBe(false)
    expect(isQuantityAllowedForUnit(1.5, 'square-metre')).toBe(false)
    expect(stepQuantityForUnit(1, 'kg', -1)).toBe(0.999)
    expect(stepQuantityForUnit(0.999, 'kg', 1)).toBe(1)
    expect(stepQuantityForUnit(1, 'piece', -1)).toBeNull()
    expect(stepQuantityForUnit(1, 'piece', 1)).toBe(2)
  })

  test('gram and ml remain whole in their base units; unknown units default whole', () => {
    expect(isQuantityAllowedForUnit(1, 'gram')).toBe(true)
    expect(isQuantityAllowedForUnit(1.5, 'gram')).toBe(false)
    expect(isQuantityAllowedForUnit(5, 'ml')).toBe(true)
    expect(isQuantityAllowedForUnit(5.5, 'ml')).toBe(false)
    expect(isQuantityAllowedForUnit(1.5, 'crate')).toBe(false)
    expect(isQuantityAllowedForUnit(1.5, 'custom unit')).toBe(false)
  })
})
