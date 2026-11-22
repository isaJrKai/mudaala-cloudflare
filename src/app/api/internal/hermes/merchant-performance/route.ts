import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db, withRequestDb } from '@/lib/db'
import { isAuthorisedHermesRequest } from '@/lib/hermes-service-auth'
import { verifyMerchantAnalyticsCapability } from '@/lib/hermes-merchant-capability'
import { analyzeMerchantPerformance } from '../../../../../../intelligence/modules/mci27-merchant-performance-analyst/engine'
import type { MerchantAnalyticsSnapshot } from '../../../../../../intelligence/contracts/modules/mci27'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

const MAX_BODY_BYTES = 8 * 1024
const requestSchema = z.object({ capability: z.string().min(40).max(4096) }).strict()
const DAY_MS = 24 * 60 * 60 * 1000

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  })
}

async function readBodyCapped(request: Request): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel('merchant analytics request too large')
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

function kampalaDay(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const part = (type: 'year' | 'month' | 'day') => parts.find((value) => value.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function shiftDay(day: string, offset: number): string {
  const value = new Date(`${day}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + offset)
  return value.toISOString().slice(0, 10)
}

function elapsedDays(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00.000Z`)
  const b = Date.parse(`${end}T00:00:00.000Z`)
  return Math.max(0, Math.floor((b - a) / DAY_MS))
}

function sumShopRows(rows: Array<{ _sum: { views: number | null; callClicks: number | null; whatsappClicks: number | null; shareClicks: number | null } }>) {
  return rows.reduce((total, row) => ({
    views: total.views + (row._sum.views ?? 0),
    contact_taps: total.contact_taps + (row._sum.callClicks ?? 0) + (row._sum.whatsappClicks ?? 0),
    share_clicks: total.share_clicks + (row._sum.shareClicks ?? 0),
  }), { views: 0, contact_taps: 0, share_clicks: 0 })
}

function listingRef(id: string): string {
  return `listing-${createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 12)}`
}

async function loadMerchantSnapshot(userId: string, days: 7 | 28 | 90): Promise<{
  snapshot: MerchantAnalyticsSnapshot
  truncatedListings: boolean
}> {
  const today = kampalaDay()
  const from = shiftDay(today, -(days - 1))
  const previousFrom = shiftDay(today, -((days * 2) - 1))
  const [dailyRows, listingRows] = await Promise.all([
    db.listingDailyAnalytics.groupBy({
      by: ['day'],
      where: { ownerId: userId, day: { gte: previousFrom, lte: today } },
      _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
      orderBy: { day: 'asc' },
    }),
    db.listing.findMany({
      where: { userId, isSeed: false },
      select: { id: true, category: true, taxonomyId: true, status: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
      take: 201,
    }),
  ])

  const includedListings = listingRows.slice(0, 200)
  const includedListingIds = includedListings.map((listing) => listing.id)
  const listingAnalytics = includedListingIds.length
    ? await db.listingDailyAnalytics.groupBy({
      by: ['listingId'],
      where: {
        ownerId: userId,
        listingId: { in: includedListingIds },
        day: { gte: from, lte: today },
      },
      _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
    })
    : []

  const currentRows = dailyRows.filter((row) => row.day >= from && row.day <= today)
  const previousRows = dailyRows.filter((row) => row.day >= previousFrom && row.day < from)
  const totals = sumShopRows(currentRows)
  const previousTotals = previousRows.length > 0 ? sumShopRows(previousRows) : null

  const analyticsByListing = new Map<string, { views: number; contactTaps: number; shareClicks: number }>()
  for (const row of listingAnalytics) {
    if (!row.listingId) continue
    analyticsByListing.set(row.listingId, {
      views: row._sum.views ?? 0,
      contactTaps: (row._sum.callClicks ?? 0) + (row._sum.whatsappClicks ?? 0),
      shareClicks: row._sum.shareClicks ?? 0,
    })
  }

  const truncatedListings = listingRows.length > 200
  const listings = includedListings.map((listing) => {
    const dayLive = kampalaDay(listing.publishedAt)
    const metrics = analyticsByListing.get(listing.id) ?? { views: 0, contactTaps: 0, shareClicks: 0 }
    const status = ['ACTIVE', 'FULFILLED', 'EXPIRED', 'ARCHIVED', 'HIDDEN'].includes(listing.status)
      ? listing.status as 'ACTIVE' | 'FULFILLED' | 'EXPIRED' | 'ARCHIVED' | 'HIDDEN'
      : 'HIDDEN'
    return {
      listing_id: listingRef(listing.id),
      category_id: (listing.taxonomyId ?? listing.category).slice(0, 64),
      status,
      days_live: elapsedDays(dayLive, today),
      views: metrics.views,
      contact_taps: metrics.contactTaps,
      share_clicks: metrics.shareClicks,
    }
  })

  const snapshot = {
    merchant_ref: createHash('sha256').update(userId, 'utf8').digest('hex').slice(0, 32),
    period: { days, from },
    shop_totals: totals,
    shop_daily: currentRows.map((row) => ({
      day: row.day,
      views: row._sum.views ?? 0,
      contact_taps: (row._sum.callClicks ?? 0) + (row._sum.whatsappClicks ?? 0),
      share_clicks: row._sum.shareClicks ?? 0,
    })),
    listings,
    previous_period_totals: previousTotals,
  }
  return { snapshot: snapshot as MerchantAnalyticsSnapshot, truncatedListings }
}

/**
 * Read-only, owner-scoped MCI-27 execution endpoint for the Nous Hermes MCP tool.
 * Caller identity authenticates the service; the encrypted capability independently
 * binds this task to the merchant who initiated it. No owner id is accepted in JSON.
 */
export async function POST(request: NextRequest) {
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) {
    return privateJson({ ok: false, error: 'payload_too_large' }, 413)
  }

  const rawBytes = await readBodyCapped(request)
  if (rawBytes === null) {
    return privateJson({ ok: false, error: 'payload_too_large_or_invalid' }, 413)
  }
  if (!await isAuthorisedHermesRequest(request, rawBytes)) {
    return privateJson({ ok: false, error: 'unauthorised_service_identity' }, 401)
  }

  let parsedBody: unknown
  try {
    parsedBody = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBytes))
  } catch {
    return privateJson({ ok: false, error: 'invalid_request' }, 400)
  }
  const parsed = requestSchema.safeParse(parsedBody)
  if (!parsed.success) {
    return privateJson({ ok: false, error: 'invalid_request' }, 400)
  }

  const capability = verifyMerchantAnalyticsCapability(parsed.data.capability)
  if (!capability) {
    return privateJson({ ok: false, error: 'invalid_or_expired_merchant_capability' }, 401)
  }

  return withRequestDb(async () => {
    try {
      const { snapshot, truncatedListings } = await loadMerchantSnapshot(capability.sub, capability.periodDays)
      const analysis = analyzeMerchantPerformance(snapshot)
      const coverageWarnings = truncatedListings
        ? [...analysis.coverage_warnings, 'Only the 200 most recently published listings were included in listing-level analysis.'].slice(0, 6)
        : analysis.coverage_warnings
      return privateJson({
        ok: true,
        generatedAt: new Date().toISOString(),
        reportingWindow: { days: capability.periodDays, timezone: 'Africa/Kampala', from: snapshot.period.from },
        visibility: 'single_merchant_aggregate_only',
        analysis: { ...analysis, coverage_warnings: coverageWarnings },
      })
    } catch {
      return privateJson({ ok: false, error: 'merchant_performance_unavailable' }, 503)
    }
  })
}
