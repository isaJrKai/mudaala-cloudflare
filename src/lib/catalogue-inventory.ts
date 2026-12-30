import { toScaledInteger, type DecimalInput } from './exact-decimal'

export type ListingAvailabilityStatus =
  | 'UNKNOWN'
  | 'IN_STOCK'
  | 'AVAILABLE_ON_ORDER'
  | 'OUT_OF_STOCK'

/**
 * Derive only the public availability state from an explicit tracked-stock
 * balance. Exact private quantity never leaves the stock ledger.
 */
export function trackedStockAvailabilityStatus(
  stockOnHand: DecimalInput | null | undefined,
): ListingAvailabilityStatus {
  if (stockOnHand == null) return 'UNKNOWN'
  const scaled = toScaledInteger(stockOnHand, 3)
  if (scaled === null || scaled < BigInt(0)) return 'UNKNOWN'
  return scaled > BigInt(0) ? 'IN_STOCK' : 'OUT_OF_STOCK'
}

/**
 * Variant stock is owned by the exact variant row, never by the parent
 * BusinessProduct. When tracking is off, keep the shop's manual assertion.
 */
export function effectiveVariantAvailabilityStatus(input: {
  trackInventory: boolean
  stockQuantity: number | null | undefined
  reportedStatus: string | null | undefined
}): ListingAvailabilityStatus {
  if (!input.trackInventory) {
    if (
      input.reportedStatus === 'IN_STOCK' ||
      input.reportedStatus === 'AVAILABLE_ON_ORDER' ||
      input.reportedStatus === 'OUT_OF_STOCK'
    ) return input.reportedStatus
    return 'UNKNOWN'
  }

  if (input.stockQuantity == null || !Number.isFinite(input.stockQuantity) || input.stockQuantity < 0) {
    return 'UNKNOWN'
  }
  return input.stockQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK'
}
