/**
 * Exact decimal parsing and arithmetic for Mudaala's commerce boundaries.
 *
 * Values may arrive as numbers (legacy API clients) or decimal strings
 * (preferred for browser form inputs). Never multiply by 10^scale in binary
 * floating point to decide whether a value has valid precision.
 */
export type DecimalInput = number | string

/**
 * Convert a decimal value to a scaled integer without rounding.
 *
 * Examples:
 *   toScaledInteger(0.29, 2)   -> 29n
 *   toScaledInteger("1.001",3) -> 100BigInt(1)
 *   toScaledInteger("1.0001",3) -> null
 *
 * Trailing zeroes beyond the allowed scale are accepted because they do not
 * change the mathematical value (1.2300 is exactly 1.23).
 */
export function toScaledInteger(value: DecimalInput, scale: number): bigint | null {
  if (!Number.isInteger(scale) || scale < 0 || scale > 18) return null
  if (typeof value === 'number' && !Number.isFinite(value)) return null

  const source = typeof value === 'number' ? value.toString() : value.trim()
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(source)
  if (!match) return null

  const negative = match[1] === '-'
  const integerPart = match[2] ?? '0'
  const fractionalPart = match[3] ?? ''
  const exponent = Number(match[4] ?? '0')
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) return null

  let digits = integerPart + fractionalPart
  const decimalPlaces = fractionalPart.length - exponent
  const removeCount = decimalPlaces - scale

  if (removeCount > 0) {
    if (removeCount >= digits.length) {
      if (/[1-9]/.test(digits)) return null
      digits = '0'
    } else {
      const discarded = digits.slice(-removeCount)
      if (/[1-9]/.test(discarded)) return null
      digits = digits.slice(0, -removeCount)
    }
  } else if (removeCount < 0) {
    digits += '0'.repeat(-removeCount)
  }

  // Avoid parsing an empty string and normalize leading zeroes.
  const normalized = digits.replace(/^0+(?=\d)/, '') || '0'
  const scaled = BigInt(normalized)
  return negative && scaled !== BigInt(0) ? -scaled : scaled
}

/** Format a scaled integer as a canonical fixed-scale decimal string. */
export function formatScaledInteger(value: bigint, scale: number): string {
  if (!Number.isInteger(scale) || scale < 0 || scale > 18) {
    throw new RangeError('Decimal scale must be an integer from 0 to 18')
  }
  const negative = value < BigInt(0)
  const absolute = negative ? -value : value
  if (scale === 0) return (negative ? '-' : '') + absolute.toString()

  const digits = absolute.toString().padStart(scale + 1, '0')
  const split = digits.length - scale
  return (negative ? '-' : '') + digits.slice(0, split) + '.' + digits.slice(split)
}

/** Parse a value and return its canonical fixed-scale string, or null. */
export function canonicalDecimal(value: DecimalInput, scale: number): string | null {
  const scaled = toScaledInteger(value, scale)
  return scaled === null ? null : formatScaledInteger(scaled, scale)
}

/**
 * Divide two integers using round-half-up, including negative values.
 * Denominator must be positive. The caller chooses the output scale by
 * choosing the numerator and denominator units.
 */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= BigInt(0)) throw new RangeError('Denominator must be positive')
  const negative = numerator < BigInt(0)
  const absolute = negative ? -numerator : numerator
  const rounded = (absolute + denominator / BigInt(2)) / denominator
  return negative ? -rounded : rounded
}

/**
 * Exact whole-unit line extension: quantity is expressed in thousandths
 * (for example 1.001 kg = 1001) and unit price is a whole currency unit.
 */
export function roundLineTotalWhole(
  quantityThousandths: bigint,
  unitPriceWhole: bigint,
): bigint {
  return divideHalfUp(quantityThousandths * unitPriceWhole, 100BigInt(0))
}
