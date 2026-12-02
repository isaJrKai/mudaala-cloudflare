import { route, jsonOk, requireUser, readIdList, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'

const NOTIFICATION_PAGE_SIZE = 50

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to see your notifications')
    const cursor = new URL(request.url).searchParams.get('cursor')
    let cursorFilter: Prisma.NotificationWhereInput = {}

    if (cursor) {
      const separator = cursor.lastIndexOf('|')
      const createdAtValue = separator > 0 ? cursor.slice(0, separator) : ''
      const id = separator > 0 ? cursor.slice(separator + 1) : ''
      const createdAt = new Date(createdAtValue)
      if (!Number.isFinite(createdAt.getTime()) || !id || id.length > 128) {
        throw new ApiError(400, 'Notification cursor is invalid. Refresh the inbox and try again.')
      }
      cursorFilter = {
        OR: [
          { createdAt: { lt: createdAt } },
          { createdAt, id: { lt: id } },
        ],
      }
    }

    // Stable timestamp + ID ordering prevents rows from being skipped when
    // several notifications share the same creation timestamp.
    const now = new Date()
    const active = { archivedAt: null, dismissedAt: null, completedAt: null }
    const [rows, unreadCount, newCount, actionCount, scheduledCount, completedCount, archivedCount] = await Promise.all([
      db.notification.findMany({
        where: { userId: user.id, ...cursorFilter },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: NOTIFICATION_PAGE_SIZE + 1,
      }),
      db.notification.count({ where: { userId: user.id, read: false } }),
      db.notification.count({ where: { userId: user.id, ...active, read: false, snoozedUntil: null } }),
      db.notification.count({ where: { userId: user.id, ...active, actionUrl: { not: null }, OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] } }),
      db.notification.count({ where: { userId: user.id, archivedAt: null, dismissedAt: null, completedAt: null, snoozedUntil: { gt: now } } }),
      db.notification.count({ where: { userId: user.id, archivedAt: null, dismissedAt: null, completedAt: { not: null } } }),
      db.notification.count({ where: { userId: user.id, archivedAt: { not: null } } }),
    ])

    const hasMore = rows.length > NOTIFICATION_PAGE_SIZE
    const notifications = rows.slice(0, NOTIFICATION_PAGE_SIZE)
    const last = notifications[notifications.length - 1]
    const nextCursor = hasMore && last ? last.createdAt.toISOString() + '|' + last.id : null

    return jsonOk({
      notifications,
      unreadCount,
      tabCounts: { new: newCount, action: actionCount, scheduled: scheduledCount, completed: completedCount, archived: archivedCount },
      nextCursor,
    })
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
