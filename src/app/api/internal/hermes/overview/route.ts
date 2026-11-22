import { NextRequest, NextResponse } from 'next/server'
import { db, withRequestDb } from '@/lib/db'
import { isAuthorisedHermesRead } from '@/lib/hermes-service-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

function ugandaDay(daysAgo = 0): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  const today = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)))
  today.setUTCDate(today.getUTCDate() - daysAgo)
  return today.toISOString().slice(0, 10)
}

/**
 * Internal, aggregate-only operational snapshot for the NousResearch Hermes
 * Agent. Never return merchant, shopper, message, listing, product or case
 * records; only platform-wide counts and sums with personal identifiers removed.
 */
export async function GET(request: NextRequest) {
  if (!await isAuthorisedHermesRead(request)) {
    return NextResponse.json({ ok: false, error: 'unauthorised_service_identity' }, { status: 401 })
  }

  return withRequestDb(async () => {
    try {
      const now = new Date()
      const since30Days = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      const since7Days = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      const sinceDay = ugandaDay(30)
      const listingBase = { isSeed: false, user: { isSeed: false } }
      const active = { ...listingBase, status: 'ACTIVE' }
      const openAppealStatuses = ['OPEN', 'IN_REVIEW', 'WAITING_ON_OWNER']
      const [registeredAccounts, shops, activeListings, activeOffers, activeRequests, openReports, listingViews,
        trackedProducts, outOfStockProducts, completedSales30d, openEnquiries, resolvedEnquiries,
        activeWholesaleProgrammes, applicationsAwaitingReview, activeWholesalePartnerships,
        growthEvents7d, growthEvents30d, unreadActiveNotifications, shopFollows,
        activeAffiliateOffers, approvedAffiliatePartnerships, pendingAffiliateConversions,
        openAppeals, activePolicyViolations, openFeedback, shopActivity] = await Promise.all([
        db.user.count({ where: { isSeed: false } }),
        db.businessProfile.count({ where: { isSeed: false, user: { isSeed: false } } }),
        db.listing.count({ where: active }),
        db.listing.count({ where: { ...active, type: 'OFFER' } }),
        db.listing.count({ where: { ...active, type: 'REQUEST' } }),
        db.report.count({ where: { status: 'OPEN' } }),
        db.listing.aggregate({ where: active, _sum: { viewCount: true } }),
        db.businessProduct.count({ where: { archived: false, trackInventory: true } }),
        db.businessProduct.count({ where: { archived: false, trackInventory: true, stockOnHand: { lte: 0 } } }),
        db.sale.count({ where: { status: 'COMPLETED', soldAt: { gte: since30Days } } }),
        db.enquiry.count({ where: { status: 'OPEN' } }),
        db.enquiry.count({ where: { status: 'RESOLVED' } }),
        db.wholesaleProgramme.count({ where: { status: 'ACTIVE' } }),
        db.retailerApplication.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'] } } }),
        db.wholesalePartnership.count({ where: { status: 'ACTIVE' } }),
        db.merchantGrowthEvent.count({ where: { createdAt: { gte: since7Days } } }),
        db.merchantGrowthEvent.count({ where: { createdAt: { gte: since30Days } } }),
        db.notification.count({ where: { read: false, archivedAt: null, dismissedAt: null, completedAt: null } }),
        db.shopFollow.count(),
        db.affiliateOffer.count({ where: { status: 'ACTIVE' } }),
        db.affiliatePartnership.count({ where: { status: 'APPROVED' } }),
        db.affiliateConversion.count({ where: { status: 'PENDING' } }),
        db.appealCase.count({ where: { status: { in: openAppealStatuses } } }),
        db.policyViolation.count({ where: { reversedAt: null } }),
        db.feedback.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
        db.shopDailyAnalytics.aggregate({
          where: { day: { gte: sinceDay } },
          _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
        }),
      ])

      return NextResponse.json({
        ok: true,
        generatedAt: now.toISOString(),
        reportingWindow: { days: 30, timezone: 'Africa/Kampala' },
        visibility: 'aggregate_only',
        metrics: {
          registeredAccounts,
          shops,
          activeListings,
          activeOffers,
          activeRequests,
          openReports,
          listingViews: listingViews._sum.viewCount ?? 0,
          merchantOperations: {
            trackedProducts,
            outOfStockProducts,
            completedSales30d,
            openEnquiries,
            resolvedEnquiries,
            growthEvents7d,
            growthEvents30d,
          },
          shopActivity: {
            views30d: shopActivity._sum.views ?? 0,
            callClicks30d: shopActivity._sum.callClicks ?? 0,
            whatsappClicks30d: shopActivity._sum.whatsappClicks ?? 0,
            shareClicks30d: shopActivity._sum.shareClicks ?? 0,
            shopFollows,
            unreadActiveNotifications,
          },
          partnerships: {
            activeWholesaleProgrammes,
            applicationsAwaitingReview,
            activeWholesalePartnerships,
            activeAffiliateOffers,
            approvedAffiliatePartnerships,
            pendingAffiliateConversions,
          },
          trustAndSafety: {
            openReports,
            openAppeals,
            activePolicyViolations,
            openFeedback,
          },
        },
      }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
    } catch {
      return NextResponse.json({ ok: false, error: 'operational_snapshot_unavailable' }, { status: 503 })
    }
  })
}
