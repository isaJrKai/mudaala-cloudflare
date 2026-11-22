import { NextRequest, NextResponse } from 'next/server'
import { db, withRequestDb } from '@/lib/db'
import { isAuthorisedHermesRead } from '@/lib/hermes-service-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(request: NextRequest) {
  if (!await isAuthorisedHermesRead(request)) {
    return NextResponse.json({ ok: false, error: 'unauthorised_service_identity' }, { status: 401 })
  }

  return withRequestDb(async () => {
    try {
        const listingBase = { isSeed: false, user: { isSeed: false } }
      const active = { ...listingBase, status: 'ACTIVE' }
      const [registeredAccounts, shops, activeListings, activeOffers, activeRequests, openReports, views] = await Promise.all([
        db.user.count({ where: { isSeed: false } }),
        db.businessProfile.count({ where: { isSeed: false, user: { isSeed: false } } }),
        db.listing.count({ where: active }),
        db.listing.count({ where: { ...active, type: 'OFFER' } }),
        db.listing.count({ where: { ...active, type: 'REQUEST' } }),
        db.report.count({ where: { status: 'OPEN' } }),
        db.listing.aggregate({ where: active, _sum: { viewCount: true } }),
      ])

      return NextResponse.json({
        ok: true,
        generatedAt: new Date().toISOString(),
        visibility: 'aggregate_only',
        metrics: {
          registeredAccounts,
          shops,
          activeListings,
          activeOffers,
          activeRequests,
          openReports,
          listingViews: views._sum.viewCount ?? 0,
        },
      }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
    } catch {
      return NextResponse.json({ ok: false, error: 'operational_snapshot_unavailable' }, { status: 503 })
    }
  })
}
