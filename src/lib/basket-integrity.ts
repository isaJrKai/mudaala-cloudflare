export type BasketAvailabilityStatus = 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'

export interface BasketListingSnapshot {
  title: string
  price: number | null
  currency: string
  unit: string | null
  availabilityStatus: BasketAvailabilityStatus
}

export type BasketLineCheck =
  | { state: 'ACTIVE'; listing: BasketListingSnapshot }
  | { state: 'NOT_ACTIVE' | 'NOT_FOUND' | 'UNVERIFIED' }

/** A failed network/server check is not evidence that a listing was deleted. */
export function failedBasketLineCheck(error: unknown): BasketLineCheck {
  const status = typeof error === 'object' && error !== null && 'status' in error
    ? (error as { status?: unknown }).status
    : undefined
  return status === 404 ? { state: 'NOT_FOUND' } : { state: 'UNVERIFIED' }
}

/** Compare the exact product details a buyer accepted with the current listing. */
export function basketLineNeedsUpdate(
  line: Pick<BasketListingSnapshot, 'title' | 'price' | 'currency' | 'unit'>,
  check: BasketLineCheck | undefined,
): check is Extract<BasketLineCheck, { state: 'ACTIVE' }> {
  if (!check || check.state !== 'ACTIVE') return false
  const current = check.listing
  return line.title !== current.title
    || line.price !== current.price
    || line.currency !== current.currency
    || line.unit !== current.unit
}

/**
 * Payment handoff is allowed only for a verified, explicitly in-stock item
 * with a listed price whose details still match the buyer's accepted snapshot.
 * UNKNOWN and AVAILABLE_ON_ORDER need a seller conversation first.
 */
export function isBasketLinePaymentReady(
  line: Pick<BasketListingSnapshot, 'title' | 'price' | 'currency' | 'unit'>,
  check: BasketLineCheck | undefined,
): boolean {
  return Boolean(
    check
    && check.state === 'ACTIVE'
    && check.listing.availabilityStatus === 'IN_STOCK'
    && check.listing.price !== null
    && !basketLineNeedsUpdate(line, check),
  )
}
