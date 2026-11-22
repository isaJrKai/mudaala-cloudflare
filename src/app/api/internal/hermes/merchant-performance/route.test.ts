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

const listingDailyGroupBy = mock(async (args: { by: string[] }) => {
  if (args.by[0] === 'day') {
    return [
      { day: dayOffset(-7), _sum: { views: 140, callClicks: 0, whatsappClicks: 0, shareClicks: 0 } },
      { day: dayOffset(-6), _sum: { views: 50, callClicks: 0, whatsappClicks: 0, shareClicks: 1 } },
      { day: dayOffset(0), _sum: { views: 20, callClicks: 0, whatsappClicks: 0, shareClicks: 2 } },
    ]
  }
  return [
    { listingId: 'raw-listing-a', _sum: { views: 50, callClicks: 0, whatsappClicks: 0, shareClicks: 1 } },
    { listingId: 'raw-listing-b', _sum: { views: 20, callClicks: 0, whatsappClicks: 0, shareClicks: 2 } },
    { listingId: 'raw-listing-c', _sum: { views: 0, callClicks: 0, whatsappClicks: 0, shareClicks: 0 } },
  ]
})
const listingRows = mock(async () => [
  { id: 'raw-listing-a', category: 'Electronics', taxonomyId: 'electronics-phones', status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
  { id: 'raw-listing-b', category: 'Electronics', taxonomyId: 'electronics-accessories', status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
  { id: 'raw-listing-c', category: 'Home', taxonomyId: null, status: 'ACTIVE', publishedAt: new Date(Date.now() - 30 * 86_400_000) },
])
const dbMock = {
  listing: { findMany: listingRows },
  listingDailyAnalytics: { groupBy: listingDailyGroupBy },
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
  listingRows.mockClear()
  listingDailyGroupBy.mockClear()
}

test('MCI-27 reads only the merchant owner bound by the encrypted capability', async () => {
  authorised = true
  capability = { sub: 'merchant-owner-private-id', periodDays: 7 }
  clearCalls()

  const response = await POST(request({ capability: 'v1.' + 'e'.repeat(64) }))
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(body.visibility).toBe('single_merchant_aggregate_only')
  expect(body.reportingWindow.days).toBe(7)
  expect(listingDailyGroupBy.mock.calls[0]?.[0].where.ownerId).toBe('merchant-owner-private-id')
  expect(listingRows.mock.calls[0]?.[0].where.userId).toBe('merchant-owner-private-id')
  expect(listingDailyGroupBy.mock.calls[1]?.[0].where.ownerId).toBe('merchant-owner-private-id')
  expect(listingDailyGroupBy.mock.calls[1]?.[0].where.listingId.in).toEqual(['raw-listing-a', 'raw-listing-b', 'raw-listing-c'])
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

  const response = await POST(request({ capability: 'v1.' + 'e'.repeat(64) }))
  expect(response.status).toBe(401)
  expect(listingDailyGroupBy).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
  expect(listingDailyGroupBy).not.toHaveBeenCalled()
})

test('invalid or expired merchant capabilities fail closed before database access', async () => {
  authorised = true
  capability = null
  clearCalls()

  const response = await POST(request({ capability: 'v1.' + 'x'.repeat(64) }))
  expect(response.status).toBe(401)
  expect(listingDailyGroupBy).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
})

test('caller cannot override merchant scope with a body-supplied owner id', async () => {
  authorised = true
  capability = { sub: 'merchant-owner-private-id', periodDays: 7 }
  clearCalls()

  const response = await POST(request({
    capability: 'v1.' + 'e'.repeat(64),
    owner_id: 'attacker-selected-owner',
  }))
  expect(response.status).toBe(400)
  expect(listingDailyGroupBy).not.toHaveBeenCalled()
  expect(listingRows).not.toHaveBeenCalled()
})
