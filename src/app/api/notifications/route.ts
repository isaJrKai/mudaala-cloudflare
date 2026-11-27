import { route, jsonOk, requireUser, readIdList, ApiError } from '@/lib/api'
import { db } from '@/lib/db'

const NOTIFICATION_PAGE_SIZE = 50

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to see your notifications')
    // Expiry and expiring-soon notifications are produced by the scheduled
    // maintenance job, not as a write side effect of opening the inbox.
    const rawCursor = new URL(request.url).searchParams.get('cursor')
    if (rawCursor && (rawCursor.length > 128 || !/^[A-Za-z0-9_-]+$/.test(rawCursor))) {
      throw new ApiError(400, 'Invalid notification cursor')
    }
    if (rawCursor) {
      const ownedCursor = await db.notification.findFirst({
        where: { id: rawCursor, userId: user.id },
        select: { id: true },
      })
      if (!ownedCursor) throw new ApiError(400, 'This notification page is no longer available. Refresh your inbox.')
    }

    const [rows, unreadCount] = await Promise.all([
      db.notification.findMany({
        where: { userId: user.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: NOTIFICATION_PAGE_SIZE + 1,
        ...(rawCursor ? { cursor: { id: rawCursor }, skip: 1 } : {}),
      }),
      db.notification.count({ where: { userId: user.id, read: false } }),
    ])
    const hasMore = rows.length > NOTIFICATION_PAGE_SIZE
    const notifications = rows.slice(0, NOTIFICATION_PAGE_SIZE)
    const nextCursor = hasMore ? notifications[notifications.length - 1]?.id ?? null : null
    return jsonOk({ notifications, unreadCount, nextCursor })
  })
}

// Clear (delete) notifications. Accepts ?ids=a,b or ?ids=all - the remove
// counterpart of mark-read: read keeps history, clear is gone for good, so
// the UI confirms before calling this. userId filter scopes every delete to
// the caller; a user can never clear another user's alerts.
export async function DELETE(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const raw = new URL(request.url).searchParams.get('ids')
    const ids = readIdList(raw)
    if (ids === null) throw new ApiError(400, 'Specify ids or "all"')

    if (ids === 'all') {
      await db.notification.deleteMany({ where: { userId: user.id } })
    } else {
      await db.notification.deleteMany({ where: { id: { in: ids }, userId: user.id } })
    }
    return jsonOk({ ok: true })
  })
}
