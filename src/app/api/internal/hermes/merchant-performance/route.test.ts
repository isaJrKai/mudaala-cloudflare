import { expect, mock, test } from 'bun:test'
import { NextRequest } from 'next/server'

let authorised = true
let capability: { sub: string; periodDays: 7 | 28 | 90 } | null = {
  sub: 'merchant-owner-private-id',
  periodDays: 7,
}

function dayOffset(days: number): string {
  const value = new Date()
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const part = (type: 'year' | 'month' | 'day') => parts.find((entry) => entry.type === type)?.value ?? ''
  const today = new Date(Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day'))))
  today.setUTCDate(today.getUTCDate() + days)
  return today.toISOString().slice(0, 10)
}

const shopRows = mock(async () => [
  { day: dayOffset(-7), views: 140, callClicks: 0, whatsappClicks: 0, shareClicks: 0 },
  { day: dayOffset(0), views: 70, callClicks: 0, whatsappClicks: 0, shareClicks: 3 },
])
const listingRows = mock(async () => [
  { id: 'raw-listing-a', category: 'Electronics', taxonomyId: 'electronics-phones', status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
  { id: 'raw-listing-b', category: 'Electronics', taxonomyId: 'electronics-accessories', status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
  { id: 'raw-listing-c', category: 'Home', taxonomyId: null, status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
])
const listingAnalytics = mock(async () => [
  { listingId: 'raw-listing-a', _sum: { views: 50, callClicks: 0, whatsappClicks: 0, shareClicks: 1 } },
  { listingId: 'raw-listing-b', _sum: { views: 20, callClicks: 0, whatsappClicks: 0, shareClicks: 2 } },
  { listingId: 'raw-listing-c', _sum: { views: 0, callClicks: 0, whatsappClicks: 0, shareClicks: 0 } },
])
const dbMock = {
  shopDailyAnalytics: { findMany: shopRows },
  listing: { findMany: listingRows },
  listingDailyAnalytics: { groupBy: listingAnalytics },
}

mock.module('@/lib/db', () => ({
  db: dbMock,
  withRequestDb: async (handler: () => Promise<unknown>) => handler(),
}))
mock.module('@/lib/hermes-service-auth', () => ({
  isAuthorisedHermesRequest: mock(async () => authorised),
}))
mock.module('@/lib/hermes-merchant-capability', () => ({
  verifyMerchantAnalyticsCapability: mock(() => capability),
}))

const { POST } = await import('./route')

function request(body: unknown) {
  return new NextRequest('https://mudaala.store/api/internal/hermes/merchant-performance', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function clearCalls() {
  shopRows.mockClear()
  listingRows.mockClear()
  listingAnalytics.mockClear()
}

test('MCI-27 reads only the merchant owner bound by the encrypted capability', async () => {
  authorised = true
  capability = { sub: 'merchant-owner-private-id', periodDays: 7 }
  clearCalls()

  const response = await POST(request({ capability: 'v1.encrypted-capability-test' }))
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(body.visibility).toBe('single_merchant_aggregate_only')
  expect(body.reportingWindow.days).toBe(7)
  expect(shopRows.mock.calls[0]?.[0].where.ownerId).toBe('merchant-owner-private-id')
  expect(listingRows.mock.calls[0]?.[0].where.userId).toBe('merchant-owner-private-id')
  expect(listingAnalytics.mock.calls[0]?.[0].where.ownerId).toBe('merchant-owner-private-id')
  expect(body.analysis.insights.some((item: { id: string }) => item.id === 'ZERO_CONTACT')).toBe(true)
  expect(body.analysis.insights.some((item: { id: string }) => item.id === 'VIEWS_FALLING')).toBe(true)
  expect(body.analysis.insights.some((item: { id: string }) => item.id.startsWith('DEAD_LISTING_listing-'))).toBe(true)

  const serialised = JSON.stringify(body)
  for (const forbidden of ['merchant-owner-private-id', 'raw-listing-a', 'raw-listing-b', 'raw-listing-c', 'phone', 'email']) {
    expect(serialised).not.toContain(forbidden)
  }
})

test('unauthorised service callers are rejected before database access', async () => {
  authorised = false
  clearCalls()

  const response = await POST(request({ capability: 'v1.encrypted-capability-test' }))
  expect(response.status).toBe(401)
  expect(shopRows).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
  expect(listingAnalytics).not.toHaveBeenCalled()
})

test('invalid or expired merchant capabilities fail closed before database access', async () => {
  authorised = true
  capability = null
  clearCalls()

  const response = await POST(request({ capability: 'v1.expired-capability-test' }))
  expect(response.status).toBe(401)
  expect(shopRows).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
})

test('caller cannot override merchant scope with a body-supplied owner id', async () => {
  authorised = true
  capability = { sub: 'merchant-owner-private-id', periodDays: 7 }
  clearCalls()

  const response = await POST(request({
    capability: 'v1.encrypted-capability-test',
    owner_id: 'attacker-selected-owner',
  }))
  expect(response.status).toBe(400)
  expect(shopRows).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
})
