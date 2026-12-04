/**
 * UGX is a zero-decimal currency in Mudaala. Statistical medians can produce
 * half-shilling values when a sample has an even number of observations;
 * round only the final published median to the nearest whole shilling.
 */
export function roundUgxMedian(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError('UGX median must be a finite, non-negative amount')
  }
  return Math.round(value)
}
