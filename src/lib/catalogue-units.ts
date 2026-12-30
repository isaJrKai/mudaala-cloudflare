/**
 * Explicit physical-unit comparability for catalogue quantities.
 *
 * Only units with unambiguous fixed physical relationships are normalised.
 * Package, container, trade and count units stay incomparable until a
 * category-specific pack definition is supplied and reviewed.
 */

import { toScaledInteger, type DecimalInput } from './exact-decimal'
import { isQuantityAllowedForUnit } from './quantity-policy'

export type PhysicalDimension = 'mass' | 'volume' | 'length' | 'area'

interface UnitMeasure {
  dimension: PhysicalDimension
  baseUnit: string
  /** Number of base units in one declared unit; always an exact integer. */
  factor: bigint
}

/**
 * Base quantities are represented in thousandths of the base unit.
 * Length uses micrometres so yards, feet and inches remain exact.
 */
const MEASURED_UNITS: Readonly<Record<string, UnitMeasure>> = {
  gram: { dimension: 'mass', baseUnit: 'gram', factor: BigInt(1) },
  kg: { dimension: 'mass', baseUnit: 'gram', factor: BigInt(1_000) },
  tonne: { dimension: 'mass', baseUnit: 'gram', factor: BigInt(1_000_000) },

  ml: { dimension: 'volume', baseUnit: 'ml', factor: BigInt(1) },
  litre: { dimension: 'volume', baseUnit: 'ml', factor: BigInt(1000) },
  'cubic-metre': { dimension: 'volume', baseUnit: 'ml', factor: BigInt(1000000) },

  metre: { dimension: 'length', baseUnit: 'micrometre', factor: BigInt(1000000) },
  yard: { dimension: 'length', baseUnit: 'micrometre', factor: BigInt(914_400) },
  foot: { dimension: 'length', baseUnit: 'micrometre', factor: BigInt(304_800) },
  inch: { dimension: 'length', baseUnit: 'micrometre', factor: BigInt(25_400) },

  'square-metre': { dimension: 'area', baseUnit: 'square-metre', factor: BigInt(1) },
}

export interface NormalizedMeasuredQuantity {
  dimension: PhysicalDimension
  baseUnit: string
  /** Exact integer quantity at a fixed scale of 1,000. */
  scaledBaseQuantity: bigint
  scale: 3
}

/**
 * Return null for custom/package/count/container units, invalid precision,
 * zero/negative quantities, or units without a reviewed fixed conversion.
 */
export function normalizeMeasuredQuantityToBase(
  quantity: DecimalInput,
  unit: string | null | undefined,
): NormalizedMeasuredQuantity | null {
  const key = unit?.trim().toLowerCase() ?? ''
  const definition = MEASURED_UNITS[key]
  if (!definition || !isQuantityAllowedForUnit(quantity, key)) return null

  const scaledQuantity = toScaledInteger(quantity, 3)
  if (scaledQuantity === null || scaledQuantity <= BigInt(0)) return null

  return {
    dimension: definition.dimension,
    baseUnit: definition.baseUnit,
    scaledBaseQuantity: scaledQuantity * definition.factor,
    scale: 3,
  }
}

/**
 * Compare two positive quantities only when their dimensions are identical
 * and both units have explicit, exact conversion factors.
 * Returns -1, 0 or 1; null means incomparable.
 */
export function compareMeasuredQuantities(
  left: { quantity: DecimalInput; unit: string | null | undefined },
  right: { quantity: DecimalInput; unit: string | null | undefined },
): -1 | 0 | 1 | null {
  const a = normalizeMeasuredQuantityToBase(left.quantity, left.unit)
  const b = normalizeMeasuredQuantityToBase(right.quantity, right.unit)
  if (!a || !b || a.dimension !== b.dimension || a.baseUnit !== b.baseUnit) return null

  if (a.scaledBaseQuantity < b.scaledBaseQuantity) return -1
  if (a.scaledBaseQuantity > b.scaledBaseQuantity) return 1
  return 0
}

/** Exposes whether a unit has a reviewed physical conversion definition. */
export function isExplicitlyMeasuredUnit(unit: string | null | undefined): boolean {
  return Boolean(unit && Object.prototype.hasOwnProperty.call(MEASURED_UNITS, unit.trim().toLowerCase()))
}
