// Maintenance sweep endpoint - runs the real expiry + expiring-soon processes.
// In production this is called by a scheduler (cron / Supabase pg_cron) that
// presents the shared secret: header x-cron-secret must match CRON_SECRET.
// It is idempotent, so calling it repeatedly is safe. Fails closed: if
// CRON_SECRET is not configured the endpoint refuses to run rather than being
// world-open. (Expiry inside the app does not depend on this endpoint -
// public reads run the same sweep.)

import { createHash, timingSafeEqual } from 'node:crypto'
import { headers } from 'next/headers'
import { route, jsonOk, jsonError } from '@/lib/api'
import { db } from '@/lib/db'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'
import { MARKETPLACE_DEMAND_RETENTION_DAYS } from '@/lib/marketplace-demand'
import { expireOverdueListings, notifyExpiringSoon } from '@/lib/listings'
import { recordPriceSnapshots } from '@/lib/price-trends'
import { retryPendingEnquiryMessages } from '@/lib/enquiry-delivery'
import { cleanupExpiredTelegramIntakeSessions } from '@/lib/intelligence/telegram-intake-store'
import { DISCOVERY_DECISION_RETENTION_DAYS } from '@/lib/discovery-decision'

function secretMatches(presented: string | null, configured: string | undefined): boolean {
  if (!configured || !presented) return false
  // Hash both sides so length differences cannot leak via timing.
  const a = createHash('sha256').update(presented).digest()
  const b = createHash('sha256').update(configured).digest()
  return timingSafeEqual(a, b)
}

export async function POST() {
  return route(async () => {
    const hdrs = await headers()
    const presented = hdrs.get('x-cron-secret')
    const configured = process.env.CRON_SECRET

    if (!configured) {
      return jsonError(503, 'Sweep endpoint is not configured. Set CRON_SECRET to enable scheduled sweeps')
    }
    if (!secretMatches(presented, configured)) {
      return jsonError(403, 'Invalid cron secret')
    }

    const expired = await expireOverdueListings()
    const expiring = await notifyExpiringSoon()
    // Daily price medians - same sweep, derived honestly from ACTIVE listings.
    const priceSnapshots = await recordPriceSnapshots()
    // Enquiry message rows are the durable Telegram outbox; only a bounded
    // due page is retried per maintenance sweep.
    const enquiryDeliveries = await retryPendingEnquiryMessages(10)
    // Search telemetry is deliberately short-lived daily word aggregates.
    // Retain 90 Kampala calendar days and prune it with the existing sweep.
    const expiredMarketplaceSearchTerms = await db.marketplaceSearchTermDaily.findMany({
      where: { day: { lt: ugandaCalendarDayOffset(MARKETPLACE_DEMAND_RETENTION_DAYS) } },
      orderBy: { day: 'asc' },
      take: 500,
      select: { id: true },
    })
    const marketplaceSearchTermsPruned = expiredMarketplaceSearchTerms.length
      ? await db.marketplaceSearchTermDaily.deleteMany({
          where: { id: { in: expiredMarketplaceSearchTerms.map((row) => row.id) } },
        })
      : { count: 0 }
    // Exposure counters are short-lived diagnostics, not a user history.
    // Delete at most 500 expired aggregates per sweep to keep this work bounded.
    const expiredExposureRows = await db.listingExposureDaily.findMany({
      where: { day: { lt: ugandaCalendarDayOffset(90) } },
      orderBy: [{ day: 'asc' }, { listingId: 'asc' }],
      take: 500,
      select: { listingId: true, day: true, surface: true, posBucket: true },
    })
    const listingExposurePruned = expiredExposureRows.length
      ? await db.listingExposureDaily.deleteMany({
          where: {
            OR: expiredExposureRows.map((row) => ({
              listingId: row.listingId,
              day: row.day,
              surface: row.surface,
              posBucket: row.posBucket,
            })),
          },
        })
      : { count: 0 }

    // Decision snapshots contain anonymous ranking evidence, not buyer profiles.
    // Keep the same 90-day horizon as exposure telemetry and prune a bounded page.
    // DiscoveryDecisionExposure rows cascade when their parent decision is deleted.
    const discoveryDecisionCutoff = new Date(
      ugandaCalendarDayOffset(DISCOVERY_DECISION_RETENTION_DAYS) + 'T00:00:00+03:00',
    )
    const expiredDiscoveryDecisions = await db.discoveryDecision.findMany({
      where: { createdAt: { lt: discoveryDecisionCutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 500,
      select: { id: true },
    })
    const discoveryDecisionsPruned = expiredDiscoveryDecisions.length
      ? await db.discoveryDecision.deleteMany({
          where: { id: { in: expiredDiscoveryDecisions.map((row) => row.id) } },
        })
      : { count: 0 }

    let telegramIntakeExpired = 0
    let telegramIntakeCleanupError = false
    try {
      telegramIntakeExpired = await cleanupExpiredTelegramIntakeSessions(500)
    } catch (error) {
      telegramIntakeCleanupError = true
      console.error('[cron] Telegram intake cleanup failed:', error instanceof Error ? error.name : 'unknown error')
    }
    return jsonOk({ expired, expiringNotified: expiring, priceSnapshots, enquiryDeliveries, marketplaceSearchTermsPruned: marketplaceSearchTermsPruned.count, listingExposurePruned: listingExposurePruned.count, discoveryDecisionsPruned: discoveryDecisionsPruned.count, telegramIntakeExpired, telegramIntakeCleanupError })
  })
}
