/**
 * Unit-aware quantity precision. A unit is the quantity that is priced,
 * stocked and sold together. Countable/package units are indivisible; common
 * measured units may be recorded to three decimal places. Unknown/custom
 * units default to whole quantities until explicitly classified.
 */

import { toScaledInteger, type DecimalInput } from './exact-decimal'

const MEASURED_THREE_DECIMAL_UNITS = new Set([
  'kg',
  'tonne',
  'litre',
  'gallon',
  'metre',
  'yard',
  'foot',
  'inch',
  'square-metre',
  'cubic-metre',
])

// Gram and ml are already the base counted measure in this unit catalogue;
// allow whole grams/millilitres, not fractions of the smallest stated unit.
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
