import { NextResponse } from 'next/server'
import { route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { ugandaCalendarDayOffset } from '@/lib/listing-analytics'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/**
 * Aggregate-only readout for the fifth-card Spotlight experiment.
 * The event store intentionally contains no viewer, account, session or IP IDs.
 */
export async function GET() {
  return route(async () => {
    await requireAdmin('Only a Mudaala administrator can view discovery analytics')

    const now = new Date()
    const today = ugandaCalendarDayOffset(0, now)
    const sevenDayStart = ugandaCalendarDayOffset(6, now)
    const thirtyDayStart = ugandaCalendarDayOffset(29, now)

    const rows = await db.listingExposureDaily.groupBy({
      by: ['day', 'surface'],
      where: {
        day: { gte: thirtyDayStart, lte: today },
        posBucket: 3,
        surface: { in: ['spotlight-control', 'spotlight-explore'] },
      },
      _sum: { impressions: true, opens: true },
      orderBy: { day: 'asc' },
    })

    const summarize = (items: typeof rows) => {
      const control = items.filter((row) => row.surface === 'spotlight-control')
      const explore = items.filter((row) => row.surface === 'spotlight-explore')
      const totals = (group: typeof rows) => {
        const impressions = group.reduce((sum, row) => sum + (row._sum.impressions ?? 0), 0)
        const opens = group.reduce((sum, row) => sum + (row._sum.opens ?? 0), 0)
        // A fast open can precede the one-second impression beacon.
        const effectiveImpressions = Math.max(impressions, opens)
        return {
          impressions,
          opens,
          effectiveImpressions,
          openRate: effectiveImpressions > 0 ? opens / effectiveImpressions : null,
        }
      }
      return { control: totals(control), explore: totals(explore) }
    }

    const last7Days = rows.filter((row) => row.day >= sevenDayStart)
    const daily = Array.from({ length: 7 }, (_, index) => {
      const day = ugandaCalendarDayOffset(6 - index, now)
      const totals = summarize(rows.filter((row) => row.day === day))
      return { day, control: totals.control, explore: totals.explore }
    })

    return NextResponse.json({
      experiment: {
        name: 'Spotlight fifth-card exploration',
        policyVersion: 'controlled-exploration-v1',
        position: 5,
        windows: {
          last7Days: summarize(last7Days),
          last30Days: summarize(rows),
        },
        daily,
      },
      generatedAt: now.toISOString(),
      timezone: 'Africa/Kampala',
      privacy: 'aggregate-only',
      interpretation: 'Impressions are visibility-qualified card events; opens are card taps. These are not unique buyers or confirmed purchases.',
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
  })
}
