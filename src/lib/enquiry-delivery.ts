import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { telegramApiUrl } from '@/lib/telegram-api'

export const ENQUIRY_DELIVERY_MAX_ATTEMPTS = 5

export function enquiryDeliveryRetryAt(now: Date, attempt: number): Date | null {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= ENQUIRY_DELIVERY_MAX_ATTEMPTS) return null
  const delayMs = Math.min(60 * 60_000, 15 * 60_000 * (2 ** (attempt - 1)))
  return new Date(now.getTime() + delayMs)
}

type DeliveryOutcome = {
  status: 'SENT' | 'PENDING' | 'FAILED' | 'NOT_CLAIMED'
  delivered: boolean
}

/**
 * Claim and deliver one persisted Telegram enquiry message. The database row
 * is the outbox: a lease prevents concurrent sends, attempts are durable, and
 * failures remain retryable until the bounded attempt limit is reached.
 */
export async function processEnquiryMessageDelivery(messageId: string): Promise<DeliveryOutcome> {
  const now = new Date()
  const leaseUntil = new Date(now.getTime() + 30_000)
  const claim = await db.enquiryMessage.updateMany({
    where: {
      id: messageId,
      deliveryStatus: 'PENDING',
      deliveryAttempts: { lt: ENQUIRY_DELIVERY_MAX_ATTEMPTS },
      nextDeliveryAt: { lte: now },
      OR: [{ deliveryLeaseUntil: null }, { deliveryLeaseUntil: { lt: now } }],
    },
    data: {
      deliveryAttempts: { increment: 1 },
      deliveryLeaseUntil: leaseUntil,
    },
  })
  if (claim.count !== 1) return { status: 'NOT_CLAIMED', delivered: false }

  const message = await db.enquiryMessage.findUnique({
    where: { id: messageId },
    include: {
      enquiry: {
        select: {
          id: true,
          merchantId: true,
          shopperId: true,
          buyerTelegramHash: true,
          listing: { select: { title: true } },
        },
      },
    },
  })
  if (!message) return { status: 'NOT_CLAIMED', delivered: false }

  try {
    let chatId: number | null = null
    if (message.senderType === 'MERCHANT') {
      const identityHash = message.enquiry.buyerTelegramHash
        || (message.enquiry.shopperId ? createHash('sha256').update(message.enquiry.shopperId).digest('hex') : null)
      if (identityHash) {
        const chatKey = message.enquiry.buyerTelegramHash
          ? 'telegram:buyer-chat:' + message.enquiry.buyerTelegramHash
          : 'telegram:chat:' + identityHash
        const record = await db.appSetting.findUnique({ where: { key: chatKey } })
        const parsed = record?.value ? Number(record.value) : NaN
        if (Number.isSafeInteger(parsed)) chatId = parsed
      }
    } else {
      const record = await db.appSetting.findUnique({ where: { key: 'telegram:merchant:' + message.enquiry.merchantId } })
      if (record) {
        try {
          const settings = JSON.parse(record.value) as { activatedAt?: unknown; chatId?: unknown }
          if (typeof settings.activatedAt === 'string' && Number.isSafeInteger(settings.chatId)) {
            chatId = settings.chatId as number
          }
        } catch { /* malformed settings cannot receive enquiry messages */ }
      }
    }
    if (chatId === null) throw new Error('No active Telegram recipient is linked to this enquiry')

    const token = process.env.TELEGRAM_BOT_TOKEN
    if (!token) throw new Error('Telegram bot is not configured')
    const text = 'Mudaala enquiry · ' + message.enquiry.listing.title
      + '\nReference: ' + message.enquiry.id + '\n\n' + message.body
    const response = await fetch(telegramApiUrl(token, 'sendMessage'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error('Telegram returned HTTP ' + response.status)
    const result = await response.json() as { ok?: boolean }
    if (result.ok !== true) throw new Error('Telegram rejected the message')

    const completed = await db.enquiryMessage.updateMany({
      where: { id: messageId, deliveryStatus: 'PENDING', deliveryLeaseUntil: leaseUntil },
      data: {
        deliveryStatus: 'SENT',
        nextDeliveryAt: null,
        deliveryLeaseUntil: null,
        deliveredAt: new Date(),
        deliveryLastError: null,
      },
    })
    return { status: completed.count === 1 ? 'SENT' : 'PENDING', delivered: completed.count === 1 }
  } catch (error) {
    const failedAt = new Date()
    const retryAt = enquiryDeliveryRetryAt(failedAt, message.deliveryAttempts)
    const exhausted = retryAt === null
    await db.enquiryMessage.updateMany({
      where: { id: messageId, deliveryStatus: 'PENDING', deliveryLeaseUntil: leaseUntil },
      data: {
        deliveryStatus: exhausted ? 'FAILED' : 'PENDING',
        nextDeliveryAt: retryAt,
        deliveryLeaseUntil: null,
        deliveryLastError: error instanceof Error ? error.message.slice(0, 240) : 'Telegram delivery failed',
      },
    })
    return { status: exhausted ? 'FAILED' : 'PENDING', delivered: false }
  }
}

/** Process a bounded, leased page of due Telegram enquiry messages. */
export async function retryPendingEnquiryMessages(limit = 50) {
  const now = new Date()
  const take = Math.max(1, Math.min(100, Math.floor(limit)))
  const due = await db.enquiryMessage.findMany({
    where: {
      deliveryStatus: 'PENDING',
      deliveryAttempts: { lt: ENQUIRY_DELIVERY_MAX_ATTEMPTS },
      nextDeliveryAt: { lte: now },
      OR: [{ deliveryLeaseUntil: null }, { deliveryLeaseUntil: { lt: now } }],
    },
    orderBy: [{ nextDeliveryAt: 'asc' }, { id: 'asc' }],
    take,
    select: { id: true },
  })
  let sent = 0
  let failed = 0
  let pending = 0
  for (const item of due) {
    const outcome = await processEnquiryMessageDelivery(item.id)
    if (outcome.status === 'SENT') sent++
    else if (outcome.status === 'FAILED') failed++
    else if (outcome.status === 'PENDING') pending++
  }
  return { checked: due.length, sent, pending, failed }
}
