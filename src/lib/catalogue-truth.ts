/**
 * Buyer-facing interpretation of seller-reported listing availability.
 *
 * This deliberately does not read BusinessProduct stock. A public Listing and
 * a private stock record are separate sources until an explicit, tested
 * inventory mapping is made authoritative.
 */

export type ListingAvailabilityStatus =
  | 'UNKNOWN'
  | 'IN_STOCK'
  | 'AVAILABLE_ON_ORDER'
  | 'OUT_OF_STOCK'

export type AvailabilityFreshnessKind = 'UNKNOWN' | 'FRESH' | 'STALE'

export interface AvailabilityEvidenceInput {
  status: ListingAvailabilityStatus | string | null | undefined
  updatedAt: string | Date | null | undefined
  category: string | null | undefined
  now?: Date
}

export interface AvailabilityEvidenceAssessment {
  kind: AvailabilityFreshnessKind
  status: ListingAvailabilityStatus
  confirmedAt: Date | null
  ageHours: number | null
  freshnessWindowHours: number
}

/**
 * Initial operational freshness windows, based on the catalogue intelligence
 * spec. These are conservative starting policies, not calibrated probabilities.
 * Keep the default explicit: unsupported categories do not get a longer window.
 */
export function availabilityFreshnessWindowHours(category: string | null | undefined): number {
  const key = (category ?? '').trim().toLowerCase()

  if (key === 'farm-produce' || key === 'food-groceries' || key === 'prepared-food-drinks') return 12
  if (key === 'electronics') return 168

  // Textiles, home/kitchen, services and uncategorised offers use the
  // general non-perishable window until category-specific evidence exists.
  return 72
}

function asValidDate(value: string | Date | null | undefined): Date | null {
  if (value == null) return null
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}

function normalizeStatus(value: string | null | undefined): ListingAvailabilityStatus {
  if (
    value === 'IN_STOCK' ||
    value === 'AVAILABLE_ON_ORDER' ||
    value === 'OUT_OF_STOCK'
  ) return value
  return 'UNKNOWN'
}

export function assessListingAvailability(
  input: AvailabilityEvidenceInput,
): AvailabilityEvidenceAssessment {
  const status = normalizeStatus(input.status)
  const freshnessWindowHours = availabilityFreshnessWindowHours(input.category)
  const now = input.now ?? new Date()
  const confirmedAt = asValidDate(input.updatedAt)

  if (
    status === 'UNKNOWN' ||
    !confirmedAt ||
    !Number.isFinite(now.getTime()) ||
    confirmedAt.getTime() > now.getTime() + 5 * 60 * 1000
  ) {
    return {
      kind: 'UNKNOWN',
      status: 'UNKNOWN',
      confirmedAt: null,
      ageHours: null,
      freshnessWindowHours,
    }
  }

  // Clamp small clock skew to zero, but never let materially future-dated
  // evidence make a listing look fresher than it is.
  const ageHours = Math.max(0, now.getTime() - confirmedAt.getTime()) / 3_600_000

  return {
    kind: ageHours <= freshnessWindowHours ? 'FRESH' : 'STALE',
    status,
    confirmedAt,
    ageHours,
    freshnessWindowHours,
  }
}

export function availabilityStatusLabel(status: ListingAvailabilityStatus): string {
  switch (status) {
    case 'IN_STOCK': return 'In stock'
    case 'AVAILABLE_ON_ORDER': return 'Available on order'
    case 'OUT_OF_STOCK': return 'Out of stock'
    default: return 'Availability not confirmed'
  }
}
