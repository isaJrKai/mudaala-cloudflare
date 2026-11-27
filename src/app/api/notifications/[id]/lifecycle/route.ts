import { ApiError, jsonOk, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'

type Params = { params: Promise<{ id: string }> }

const snoozeMinutes = new Set([15, 30, 60, 1440])

export async function PATCH(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser('Sign in to manage your notifications')
    const { id } = await params
    const notification = await db.notification.findFirst({
      where: { id, userId: user.id },
      select: {
        id: true,
        actionUrl: true,
        archivedAt: true,
        dismissedAt: true,
        completedAt: true,
        snoozedUntil: true,
      },
    })
    if (!notification) throw new ApiError(404, 'Notification not found')

    const body: unknown = await request.json().catch(() => {
      throw new ApiError(400, 'Request body must be valid JSON')
    })
    if (typeof body !== 'object' || body === null || !('action' in body) || typeof body.action !== 'string') {
      throw new ApiError(400, 'Choose a notification action')
    }

    const now = new Date()
    let data: {
      read?: boolean
      archivedAt?: Date | null
      dismissedAt?: Date | null
      completedAt?: Date | null
      snoozedUntil?: Date | null
    }

    switch (body.action) {
      case 'read':
        // Opening or acknowledging a reminder cancels its pending snooze.
        data = { read: true, snoozedUntil: null }
        break
      case 'snooze': {
        if (!('minutes' in body) || typeof body.minutes !== 'number' || !snoozeMinutes.has(body.minutes)) {
          throw new ApiError(400, 'Choose 15, 30, 60, or 1440 minutes')
        }
        if (notification.archivedAt || notification.dismissedAt || notification.completedAt) {
          throw new ApiError(409, 'Restore this notification before scheduling another reminder.')
        }
        data = { read: true, snoozedUntil: new Date(now.getTime() + body.minutes * 60_000) }
        break
      }
      case 'unsnooze':
        if (!notification.snoozedUntil) throw new ApiError(409, 'This notification has no scheduled reminder.')
        if (notification.archivedAt || notification.dismissedAt || notification.completedAt) {
          throw new ApiError(409, 'Restore this notification before cancelling its reminder.')
        }
        data = { read: false, snoozedUntil: null }
        break
      case 'archive':
        if (notification.dismissedAt || notification.completedAt) {
          throw new ApiError(409, 'This notification is no longer active.')
        }
        if (notification.archivedAt) return jsonOk({ ok: true })
        data = { read: true, archivedAt: now, snoozedUntil: null }
        break
      case 'restore':
        if (!notification.archivedAt && !notification.dismissedAt) {
          throw new ApiError(409, 'This notification is not archived or dismissed.')
        }
        data = { archivedAt: null, dismissedAt: null, snoozedUntil: null, read: false }
        break
      case 'dismiss':
        if (notification.archivedAt || notification.completedAt) {
          throw new ApiError(409, 'This notification is no longer active.')
        }
        if (notification.dismissedAt) return jsonOk({ ok: true })
        data = { read: true, dismissedAt: now, snoozedUntil: null }
        break
      case 'complete':
        if (notification.archivedAt || notification.dismissedAt) {
          throw new ApiError(409, 'Restore this notification before completing its action.')
        }
        if (!notification.actionUrl) throw new ApiError(409, 'This notification has no action to complete.')
        if (notification.completedAt) return jsonOk({ ok: true })
        data = { read: true, completedAt: now, snoozedUntil: null }
        break
      default:
        throw new ApiError(400, 'Unsupported notification action')
    }

    const updated = await db.notification.updateMany({
      where: { id, userId: user.id },
      data,
    })
    if (updated.count !== 1) throw new ApiError(404, 'Notification not found')
    return jsonOk({ ok: true })
  })
}
