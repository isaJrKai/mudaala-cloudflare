import { describe, expect, it } from 'bun:test'
import { deliverPushNotificationWithDependencies } from './push-delivery.ts'

const notification = {
  id: 'notification-enquiry-fixture',
  title: 'New customer enquiry',
  body: 'A customer sent a message about a listing.',
  actionUrl: '/#/enquiries',
  actionLabel: 'Open enquiry',
  priority: 'HIGH',
}

function fixture({ subscriptions = [{ id: 'sub-1', userId: 'seller-1', endpoint: 'https://fcm.googleapis.com/fcm/send/test', p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) }], sendResult = { status: 201, ok: true }, claimCount = 1 } = {}) {
  const updateCalls = []
  const sendCalls = []
  const deleteCalls = []
  const database = {
    notification: {
      updateMany: async (args) => {
        updateCalls.push(args)
        return { count: updateCalls.length === 1 ? claimCount : 1 }
      },
    },
    pushSubscription: {
      findMany: async (args) => {
        expect(args.where).toEqual({ userId: 'seller-1' })
        return subscriptions
      },
      deleteMany: async (args) => {
        deleteCalls.push(args)
        return { count: 1 }
      },
    },
  }
  const send = async (subscription, payload) => {
    sendCalls.push({ subscription, payload })
    return typeof sendResult === 'function' ? sendResult(subscription, payload) : sendResult
  }
  const now = () => new Date('2026-12-05T06:00:00.000Z')
  return { database, send, now, updateCalls, sendCalls, deleteCalls }
}

describe('seller enquiry push delivery', () => {
  it('claims and delivers a new enquiry to the seller device, then records DELIVERED', async () => {
    const f = fixture()
    const result = await deliverPushNotificationWithDependencies('seller-1', notification, f)

    expect(result).toEqual({ subscriptions: 1, accepted: 1, rejected: 0, removed: 0, status: 'DELIVERED' })
    expect(f.sendCalls).toHaveLength(1)
    expect(f.sendCalls[0].subscription.userId).toBe('seller-1')
    expect(f.sendCalls[0].payload.title).toBe('New customer enquiry')
    expect(f.sendCalls[0].payload.body).toContain('customer')
    expect(f.sendCalls[0].payload.notificationId).toBe(notification.id)
    expect(f.sendCalls[0].payload.url).toContain('enquiries')
    expect(f.sendCalls[0].payload.priority).toBe('HIGH')
    expect(f.updateCalls).toHaveLength(2)
    expect(f.updateCalls[0].where).toMatchObject({ id: notification.id, userId: 'seller-1' })
    expect(f.updateCalls[1].data.pushDeliveryStatus).toBe('DELIVERED')
    expect(f.updateCalls[1].data.pushDeliveryLeaseUntil).toBeNull()
  })

  it('records FAILED when the provider rejects every seller device', async () => {
    const f = fixture({ sendResult: { status: 503, ok: false } })
    const result = await deliverPushNotificationWithDependencies('seller-1', notification, f)

    expect(result.status).toBe('FAILED')
    expect(result.accepted).toBe(0)
    expect(result.rejected).toBe(1)
    expect(f.updateCalls[1].data.pushDeliveryStatus).toBe('FAILED')
    expect(f.updateCalls[1].data.pushLastError).toContain('did not accept delivery')
  })

  it('removes expired subscriptions and does not report them as delivered', async () => {
    const f = fixture({ sendResult: { status: 410, ok: false } })
    const result = await deliverPushNotificationWithDependencies('seller-1', notification, f)

    expect(result.status).toBe('NO_SUBSCRIPTIONS')
    expect(result.removed).toBe(1)
    expect(f.deleteCalls).toHaveLength(1)
    expect(f.deleteCalls[0].where).toEqual({ id: 'sub-1', userId: 'seller-1' })
  })

  it('does not send twice when another worker already holds the delivery lease', async () => {
    const f = fixture({ claimCount: 0 })
    const result = await deliverPushNotificationWithDependencies('seller-1', notification, f)

    expect(result.status).toBe('NOT_CLAIMED')
    expect(f.sendCalls).toHaveLength(0)
    expect(f.updateCalls).toHaveLength(1)
  })

  it('records NO_SUBSCRIPTIONS when the seller has no registered devices', async () => {
    const f = fixture({ subscriptions: [] })
    const result = await deliverPushNotificationWithDependencies('seller-1', notification, f)

    expect(result.status).toBe('NO_SUBSCRIPTIONS')
    expect(result.subscriptions).toBe(0)
    expect(f.sendCalls).toHaveLength(0)
    expect(f.updateCalls[1].data.pushDeliveryStatus).toBe('NO_SUBSCRIPTIONS')
  })
})
