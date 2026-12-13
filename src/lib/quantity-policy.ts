/**
 * Unit-aware quantity precision. A unit is the quantity that is priced,
 * stocked and sold together. Countable/package units are indivisible; common
 * measured units may be recorded to three decimal places. Unknown/custom
 * units default to whole quantities until explicitly classified.
 */

import { formatScaledInteger, toScaledInteger, type DecimalInput } from './exact-decimal'

// These units have an explicitly defined 0.001 increment in the current
// commerce policy. Other units default to whole quantities until their
// smallest practical increment is confirmed.
const MEASURED_THREE_DECIMAL_UNITS = new Set([
  'kg',
  'tonne',
  'litre',
  'metre',
])

// Gram and ml are already the base counted measure in this unit catalogue;
// allow whole grams/millilitres, not fractions of the smallest stated unit.
// Gallon, yard, foot, inch, square-metre and cubic-metre remain whole until
// the seller-facing minimum increments for those units are formally confirmed.
const MEASURED_WHOLE_UNITS = new Set(['gram', 'ml'])

export function quantityScaleForUnit(unit: string | null | undefined): 0 | 3 {
  const normalized = unit?.trim().toLowerCase() ?? ''
  return MEASURED_THREE_DECIMAL_UNITS.has(normalized) ? 3 : 0
}

/** True only when the input is exactly representable at the unit's scale. */
export function isQuantityAllowedForUnit(
  value: DecimalInput,
  unit: string | null | undefined,
): boolean {
  const normalized = unit?.trim().toLowerCase() ?? ''
  if (MEASURED_WHOLE_UNITS.has(normalized)) return toScaledInteger(value, 0) !== null
  return toScaledInteger(value, quantityScaleForUnit(unit)) !== null
}

export function quantityStepForUnit(unit: string | null | undefined): string {
  return quantityScaleForUnit(unit) === 3 ? '0.001' : '1'
}


/** Move a quantity by the unit's smallest supported increment. */
export function stepQuantityForUnit(
  value: DecimalInput,
  unit: string | null | undefined,
  direction: -1 | 1,
): number | null {
  const current = toScaledInteger(value, 3)
  const step = toScaledInteger(quantityStepForUnit(unit), 3)
  if (current === null || step === null) return null
  const next = current + BigInt(direction) * step
  if (next <= BigInt(0)) return null
  return Number(formatScaledInteger(next, 3))
}
