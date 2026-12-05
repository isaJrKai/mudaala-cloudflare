import { route, ApiError } from '@/lib/api'
import { requireAdmin } from '@/lib/admin'
import { db } from '@/lib/db'
import { NextResponse, type NextRequest } from 'next/server'

const MAX_ROWS = 10_000
const MAX_DAYS = 93

function csvCell(value: unknown): string {
  let text = value == null ? '' : value instanceof Date ? value.toISOString() : String(value)
  if (/^\s*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

export async function GET(request: NextRequest) {
  return route(async () => {
    await requireAdmin('Only the Mudaala admin can export audit history')
    const rawDays = request.nextUrl.searchParams.get('days') ?? '30'
    if (!/^\d+$/.test(rawDays)) throw new ApiError(400, 'Invalid export window')
    const days = Number(rawDays)
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      throw new ApiError(400, `Choose an export window from 1 to ${MAX_DAYS} days`)
    }
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    const events = await db.auditLog.findMany({
      where: { createdAt: { gte: since } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_ROWS + 1,
      select: {
        id: true, actorRef: true, action: true, targetType: true, targetId: true, reason: true, createdAt: true,
        actor: { select: { user: { select: { name: true } } } },
      },
    })
    if (events.length > MAX_ROWS) throw new ApiError(413, 'The export exceeds 10,000 events. Narrow the date window.')
    const rows = [
      ['event_id', 'created_at', 'actor', 'action', 'target_type', 'target_id', 'reason'],
      ...events.map(event => [
        event.id, event.createdAt, event.actorRef ? (event.actor?.user?.name ?? 'Former account') : 'System',
        event.action, event.targetType, event.targetId, event.reason,
      ]),
    ]
    const body = rows.map(row => row.map(csvCell).join(',')).join('\r\n')
    return new NextResponse(body, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="mudaala-audit-${new Date().toISOString().slice(0,10)}.csv"`,
        'cache-control': 'no-store, max-age=0',
        'cdn-cache-control': 'no-store',
        vary: 'Cookie, Authorization',
        'x-content-type-options': 'nosniff',
      },
    })
  })
}
