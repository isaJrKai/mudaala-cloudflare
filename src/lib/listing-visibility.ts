import type { Prisma } from '@prisma/client'
import { publicListingOwnerWhere } from '@/lib/shop-visibility'

// Shared expiry predicates for read paths. Scheduled maintenance owns the
// ACTIVE -> EXPIRED state transition; readers independently enforce visibility
// from the persisted deadline so a delayed sweep never leaks stale stock.
export function activeListingExpiryFilter(now: Date = new Date()) {
  return { expiresAt: { gt: now } } as const
}

export function visibleListingStatus(
  status: string,
  expiresAt: Date,
  now: Date = new Date(),
): string {
  return status === 'ACTIVE' && expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : status
}

/**
 * One source of truth for persisted listing state and its live expiry deadline.
 * Use this for seller-owned retail readiness and other non-public contexts.
 */
export function activeListingEligibilityWhere(now: Date = new Date()) {
  return { status: 'ACTIVE', expiresAt: { gt: now } } as const
}

/**
 * Public market statistics and discovery must apply the same owner visibility
 * rule as public listing reads, in addition to OFFER status and expiry.
 */
export function activePublicOfferWhere(now: Date = new Date()): Prisma.ListingWhereInput {
  return {
    ...activeListingEligibilityWhere(now),
    type: 'OFFER',
    user: { is: publicListingOwnerWhere },
  }
}
