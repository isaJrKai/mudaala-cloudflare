import { expect, mock, test } from 'bun:test'
import { NextRequest } from 'next/server'

let authorised = true

const count = () => mock(async (_args?: unknown) => 0)
const dbMock = {
  user: { count: count() },
  businessProfile: { count: count() },
  listing: { count: count(), aggregate: mock(async () => ({ _sum: { viewCount: 0 } })) },
  report: { count: count() },
  businessProduct: { count: count() },
  sale: { count: count() },
  enquiry: { count: count() },
  wholesaleProgramme: { count: count() },
  retailerApplication: { count: count() },
  wholesalePartnership: { count: count() },
  merchantGrowthEvent: { count: count() },
  notification: { count: count() },
  shopFollow: { count: count() },
  affiliateOffer: { count: count() },
  affiliatePartnership: { count: count() },
  affiliateConversion: { count: count() },
  appealCase: { count: count() },
  policyViolation: { count: count() },
  feedback: { count: count() },
  shopDailyAnalytics: {
    aggregate: mock(async () => ({ _sum: { views: 0, callClicks: 0, whatsappClicks: 0, shareClicks: 0 } })),
  },
}

mock.module('@/lib/db', () => ({
  db: dbMock,
  withRequestDb: async (handler: () => Promise<unknown>) => handler(),
}))
mock.module('@/lib/hermes-service-auth', () => ({
  isAuthorisedHermesRead: mock(async () => authorised),
}))

const { GET } = await import('../app/api/internal/hermes/overview/route')

function request() {
  return new NextRequest('https://mudaala.store/api/internal/hermes/overview')
}

function clearCalls() {
  const methods = [
    dbMock.user.count,
    dbMock.businessProfile.count,
    dbMock.listing.count,
    dbMock.listing.aggregate,
    dbMock.report.count,
    dbMock.businessProduct.count,
    dbMock.sale.count,
    dbMock.enquiry.count,
    dbMock.wholesaleProgramme.count,
    dbMock.retailerApplication.count,
    dbMock.wholesalePartnership.count,
    dbMock.merchantGrowthEvent.count,
    dbMock.notification.count,
    dbMock.shopFollow.count,
    dbMock.affiliateOffer.count,
    dbMock.affiliatePartnership.count,
    dbMock.affiliateConversion.count,
    dbMock.appealCase.count,
    dbMock.policyViolation.count,
    dbMock.feedback.count,
    dbMock.shopDailyAnalytics.aggregate,
  ]
  for (const method of methods) method.mockClear()
}

test('Hermes operational overview exposes only aggregate operational metrics', async () => {
  authorised = true
  clearCalls()
  dbMock.user.count.mockResolvedValue(41)
  dbMock.businessProfile.count.mockResolvedValue(23)
  dbMock.listing.count.mockResolvedValueOnce(76).mockResolvedValueOnce(60).mockResolvedValueOnce(16)
  dbMock.listing.aggregate.mockResolvedValue({ _sum: { viewCount: 912 } })
  dbMock.businessProduct.count.mockResolvedValueOnce(18).mockResolvedValueOnce(3)
  dbMock.sale.count.mockResolvedValue(12)
  dbMock.enquiry.count.mockResolvedValueOnce(7).mockResolvedValueOnce(19)
  dbMock.wholesaleProgramme.count.mockResolvedValue(4)
  dbMock.retailerApplication.count.mockResolvedValue(2)
  dbMock.wholesalePartnership.count.mockResolvedValue(3)
  dbMock.merchantGrowthEvent.count.mockResolvedValueOnce(8).mockResolvedValueOnce(31)
  dbMock.notification.count.mockResolvedValue(5)
  dbMock.shopFollow.count.mockResolvedValue(11)
  dbMock.affiliateOffer.count.mockResolvedValue(6)
  dbMock.affiliatePartnership.count.mockResolvedValue(4)
  dbMock.affiliateConversion.count.mockResolvedValue(2)
  dbMock.appealCase.count.mockResolvedValue(1)
  dbMock.policyViolation.count.mockResolvedValue(2)
  dbMock.feedback.count.mockResolvedValue(3)
  dbMock.shopDailyAnalytics.aggregate.mockResolvedValue({
    _sum: { views: 400, callClicks: 31, whatsappClicks: 54, shareClicks: 22 },
  })

  const response = await GET(request())
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(body.visibility).toBe('aggregate_only')
  expect(body.metrics).toMatchObject({
    registeredAccounts: 41,
    shops: 23,
    activeListings: 76,
    activeOffers: 60,
    activeRequests: 16,
    listingViews: 912,
    merchantOperations: {
      trackedProducts: 18,
      outOfStockProducts: 3,
      completedSales30d: 12,
      openEnquiries: 7,
      resolvedEnquiries: 19,
      growthEvents7d: 8,
      growthEvents30d: 31,
    },
    shopActivity: {
      views30d: 400,
      callClicks30d: 31,
      whatsappClicks30d: 54,
      shareClicks30d: 22,
      shopFollows: 11,
      unreadActiveNotifications: 5,
    },
    partnerships: {
      activeWholesaleProgrammes: 4,
      applicationsAwaitingReview: 2,
      activeWholesalePartnerships: 3,
      activeAffiliateOffers: 6,
      approvedAffiliatePartnerships: 4,
      pendingAffiliateConversions: 2,
    },
    trustAndSafety: {
      openReports: 0,
      openAppeals: 1,
      activePolicyViolations: 2,
      openFeedback: 3,
    },
  })
  const serialized = JSON.stringify(body)
  for (const forbidden of ['phone', 'email', 'passwordHash', 'shopperId', 'merchantId', 'adminNotes', 'description', 'contact']) {
    expect(serialized).not.toContain(forbidden)
  }
})

test('Hermes operational overview rejects unauthorised callers before database access', async () => {
  authorised = false
  clearCalls()

  const response = await GET(request())
  expect(response.status).toBe(401)
  expect(await response.json()).toEqual({ ok: false, error: 'unauthorised_service_identity' })
  expect(dbMock.user.count).not.toHaveBeenCalled()
})

test('Hermes operational overview fails closed when an aggregate query fails', async () => {
  authorised = true
  clearCalls()
  dbMock.user.count.mockRejectedValueOnce(new Error('database details must not leak'))

  const response = await GET(request())
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ ok: false, error: 'operational_snapshot_unavailable' })
})
