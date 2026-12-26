import type { Prisma } from '@prisma/client'

export const COMMERCE_ORDER_STATUSES = [
  'PENDING_SELLER', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY',
  'DELIVERED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED',
] as const
export type CommerceOrderStatus = typeof COMMERCE_ORDER_STATUSES[number]

const ORDER_TRANSITIONS: Record<CommerceOrderStatus, readonly CommerceOrderStatus[]> = {
  PENDING_SELLER: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'DELIVERED', 'COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: ['COMPLETED', 'RETURN_REQUESTED'],
  COMPLETED: ['RETURN_REQUESTED'],
  REJECTED: [],
  CANCELLED: [],
  RETURN_REQUESTED: ['RETURNED', 'COMPLETED'],
  RETURNED: [],
}

export function canTransitionCommerceOrder(from: string, to: string): to is CommerceOrderStatus {
  return (COMMERCE_ORDER_STATUSES as readonly string[]).includes(from)
    && ORDER_TRANSITIONS[from as CommerceOrderStatus].includes(to as CommerceOrderStatus)
}
export function assertCommerceOrderTransition(from: string, to: string): void {
  if (!canTransitionCommerceOrder(from, to)) throw new Error(`Invalid commerce order transition: ${from} -> ${to}`)
}
export function commerceOrderEventDedupeKey(orderId: string, requestKey: string): string {
  return `${orderId}:${requestKey}`
}

export type AppendCommerceOrderEventInput = {
  orderId: string
  actorUserId?: string | null
  eventType: string
  fromStatus?: string | null
  toStatus?: string | null
  idempotencyKey: string
  details?: Prisma.InputJsonValue
  notification?: {
    userId: string
    title: string
    body: string
    actionUrl?: string
    actionLabel?: string
    priority?: 'LOW' | 'NORMAL' | 'HIGH'
  }
}

/** Call inside the order update transaction; dispatch the returned push only after commit. */
export async function appendCommerceOrderEvent(tx: Prisma.TransactionClient, input: AppendCommerceOrderEventInput) {
  if (input.fromStatus && input.toStatus) assertCommerceOrderTransition(input.fromStatus, input.toStatus)
  const prior = await tx.commerceOrderEvent.findUnique({
    where: { orderId_idempotencyKey: { orderId: input.orderId, idempotencyKey: input.idempotencyKey } },
    include: { notifications: true },
  })
  if (prior) return { event: prior, notification: prior.notifications[0] ?? null, replayed: true }

  const event = await tx.commerceOrderEvent.create({
    data: {
      orderId: input.orderId,
      actorUserId: input.actorUserId ?? null,
      eventType: input.eventType,
      fromStatus: input.fromStatus ?? null,
      toStatus: input.toStatus ?? null,
      idempotencyKey: input.idempotencyKey,
      ...(input.details ? { details: input.details } : {}),
    },
  })
  const notification = input.notification ? await tx.notification.create({
    data: {
      userId: input.notification.userId,
      type: 'COMMERCE_ORDER_EVENT',
      category: 'SYSTEM',
      priority: input.notification.priority ?? 'NORMAL',
      title: input.notification.title,
      body: input.notification.body,
      actionUrl: input.notification.actionUrl ?? '/#/notifications',
      actionLabel: input.notification.actionLabel ?? 'View update',
      source: input.eventType,
      dedupeKey: `commerce-order-event:${event.id}`,
      pushTag: `commerce-order:${input.orderId}`,
      commerceOrderEventId: event.id,
    },
  }) : null
  return { event, notification, replayed: false }
}
