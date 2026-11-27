import { route, jsonOk, requireUser, readIdList, ApiError } from '@/lib/api'
import { db } from '@/lib/db'

// Mark notifications read. Accepts ?ids=a,b or ?ids=all.
export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const raw = new URL(request.url).searchParams.get('ids')
    const ids = readIdList(raw)
    if (ids === null) throw new ApiError(400, 'Specify ids or "all"')

    const now = new Date()
    if (ids === 'all') {
      // Mark all unread items and retire any already-due snoozes the user has
      // opened before the scheduled reminder sweep runs. Future snoozes remain.
      await db.notification.updateMany({
        where: { userId: user.id, OR: [{ read: false }, { snoozedUntil: { lte: now } }] },
        data: { read: true, snoozedUntil: null },
      })
    } else {
      // userId filter guarantees a user can never mark another user's notifications.
      await db.notification.updateMany({
        where: {
          id: { in: ids },
          userId: user.id,
          OR: [{ read: false }, { snoozedUntil: { lte: now } }],
        },
        data: { read: true, snoozedUntil: null },
      })
    }
    return jsonOk({ ok: true })
  })
}
