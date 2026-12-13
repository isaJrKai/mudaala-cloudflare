import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { processEnquiryMessageDelivery } from '@/lib/enquiry-delivery'
import { restoreEnquiryInboxForIncoming } from '@/lib/conversation-inbox-state'
import { deliverPushNotification } from '@/lib/push-delivery'
import { followUpEnquiryFingerprint } from '@/lib/enquiry-idempotency'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }


type MessageCursor = { at: Date; id: string }

function readMessageCursor(value: string | null): MessageCursor | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { at?: unknown; id?: unknown }
    if (typeof parsed.at !== 'string' || typeof parsed.id !== 'string' || !/^[A-Za-z0-9_-]{2,128}$/.test(parsed.id)) {
      throw new Error('invalid cursor')
    }
    const at = new Date(parsed.at)
    if (!Number.isFinite(at.getTime())) throw new Error('invalid cursor date')
    return { at, id: parsed.id }
  } catch {
    throw new ApiError(400, 'This conversation history link is invalid. Refresh the thread.')
  }
}

function encodeMessageCursor(item: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({
    at: item.createdAt.toISOString(),
    id: item.id,
  }), 'utf8').toString('base64url')
}

export async function GET(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const enquiry = await db.enquiry.findFirst({
      where: { id, OR: [{ merchantId: user.id }, { shopperId: user.id }] },
      select: { id: true },
    })
    if (!enquiry) throw new ApiError(404, 'Enquiry not found.')

    const url = new URL(request.url)
    const cursor = readMessageCursor(url.searchParams.get('cursor'))
    // Keep the old unpaged response contract for existing callers. The unified
    // Conversations UI opts into bounded keyset pages explicitly.
    if (!url.searchParams.has('limit') && !cursor) {
      const messages = await db.enquiryMessage.findMany({
        where: { enquiryId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 200,
        select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true },
      })
      return jsonOk({ messages })
    }

    const rawLimit = Number(url.searchParams.get('limit') ?? 50)
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(50, rawLimit)) : 50
    const records = await db.enquiryMessage.findMany({
      where: {
        enquiryId: id,
        ...(cursor ? {
          OR: [
            { createdAt: { lt: cursor.at } },
            { createdAt: cursor.at, id: { lt: cursor.id } },
          ],
        } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true },
    })
    const hasMore = records.length > limit
    const page = records.slice(0, limit)
    const oldest = page[page.length - 1]
    return jsonOk({
      messages: page.reverse(),
      nextCursor: hasMore && oldest ? encodeMessageCursor(oldest) : null,
    })
  })
}

export async function POST(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const body = await parseBody(request, z.object({
      message: z.string().trim().min(1).max(1200),
      clientMessageId: z.string().uuid().optional(),
    }))
    const requestFingerprint = followUpEnquiryFingerprint({ enquiryId: id, message: body.message })
    const findPrior = () => body.clientMessageId
      ? db.enquiryMessage.findUnique({
          where: {
            senderUserId_clientMessageId: {
              senderUserId: user.id,
              clientMessageId: body.clientMessageId,
            },
          },
          select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true, requestFingerprint: true },
        })
      : Promise.resolve(null)
    const replay = async () => {
      const prior = await findPrior()
      if (!prior) return null
      if (!prior.requestFingerprint || prior.requestFingerprint !== requestFingerprint) {
        throw new ApiError(409, 'This message reference was already used for different or unverifiable content.')
      }
      return jsonOk({ message: prior, replayed: true }, 200)
    }

    // Resolve a committed retry before rate-limiting or checking whether the
    // thread remains OPEN. A response lost after commit must remain replayable.
    const priorResponse = await replay()
    if (priorResponse) return priorResponse

    const limit = await hit('enquiry:message:user:' + user.id, 20, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You are sending messages too quickly. Please wait a few minutes.')

    let created: {
      message: { id: string; senderType: string; body: string; deliveryStatus: string; createdAt: Date }
      senderType: string
      recipientId: string | null
      inApp: boolean
      replayed: boolean
      notification: { id: string; userId: string; title: string; body: string; actionUrl: string | null; actionLabel: string | null; priority: string } | null
    }
    try {
      created = await db.$transaction(async (tx) => {
        // A competing transaction may have committed after the fast lookup.
        if (body.clientMessageId) {
          const committed = await tx.enquiryMessage.findUnique({
            where: {
              senderUserId_clientMessageId: {
                senderUserId: user.id,
                clientMessageId: body.clientMessageId,
              },
            },
            select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true, requestFingerprint: true },
          })
          if (committed) {
            if (!committed.requestFingerprint || committed.requestFingerprint !== requestFingerprint) {
              throw new ApiError(409, 'This message reference was already used for different or unverifiable content.')
            }
            return {
              message: {
                id: committed.id,
                senderType: committed.senderType,
                body: committed.body,
                deliveryStatus: committed.deliveryStatus,
                createdAt: committed.createdAt,
              },
              senderType: committed.senderType,
              recipientId: null,
              inApp: true,
              replayed: true,
              notification: null,
            }
          }
        }

        // Re-check participant membership and OPEN status in the same
        // transaction as the message, inbox and notification writes.
        const current = await tx.enquiry.findFirst({
          where: { id, status: 'OPEN', OR: [{ merchantId: user.id }, { shopperId: user.id }] },
          select: {
            id: true,
            merchantId: true,
            shopperId: true,
            contactChannel: true,
            listing: { select: { title: true } },
          },
        })
        if (!current) throw new ApiError(404, 'Open enquiry not found.')
        const currentSenderType = current.merchantId === user.id ? 'MERCHANT' : 'SHOPPER'
        const currentRecipientId = currentSenderType === 'MERCHANT' ? current.shopperId : current.merchantId
        const currentInApp = current.contactChannel === 'WEB'

        const message = await tx.enquiryMessage.create({
          data: {
            enquiryId: id,
            senderType: currentSenderType,
            senderUserId: user.id,
            ...(body.clientMessageId ? { clientMessageId: body.clientMessageId, requestFingerprint } : {}),
            body: body.message,
            // WEB means durably saved in Mudaala; Telegram status tracks transport.
            deliveryStatus: currentInApp ? 'SENT' : 'PENDING',
            ...(!currentInApp ? { nextDeliveryAt: new Date() } : {}),
          },
          select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true },
        })
        await tx.enquiry.update({ where: { id }, data: { lastMessageAt: message.createdAt } })
        if (currentRecipientId) {
          await restoreEnquiryInboxForIncoming(tx, id, currentRecipientId, message.createdAt)
        }
        const notification = currentRecipientId ? await tx.notification.create({
          data: {
            userId: currentRecipientId,
            type: 'NEW_ENQUIRY_MESSAGE',
            category: 'SOCIAL',
            priority: 'NORMAL',
            title: currentSenderType === 'MERCHANT' ? 'New seller reply' : 'New customer message',
            body: (currentSenderType === 'MERCHANT' ? 'The seller replied about ' : 'A customer sent a message about ') + current.listing.title + '.',
            actionUrl: currentSenderType === 'MERCHANT' ? '/#/messages' : '/#/enquiries',
            actionLabel: 'Open messages',
            dedupeKey: 'enquiry-message:' + message.id,
          },
          select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true },
        }) : null
        return {
          message,
          senderType: currentSenderType,
          recipientId: currentRecipientId,
          inApp: currentInApp,
          replayed: false,
          notification,
        }
      }, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (body.clientMessageId && typeof error === 'object' && error !== null && 'code' in error
        && (error.code === 'P2002' || error.code === 'P2034')) {
        const racedResponse = await replay()
        if (racedResponse) return racedResponse
      }
      throw error
    }

    if (created.replayed) return jsonOk({ message: created.message, replayed: true }, 200)

    if (created.recipientId && created.notification) {
      await deliverPushNotification(created.recipientId, created.notification).catch((error) =>
        console.warn('[notifications] enquiry message push delivery failed', error instanceof Error ? error.message : 'unknown error'),
      )
    }

    if (created.inApp) return jsonOk({ message: created.message, replayed: false }, 201)

    const delivery = await processEnquiryMessageDelivery(created.message.id)
    return jsonOk({
      message: { ...created.message, deliveryStatus: delivery.status === 'NOT_CLAIMED' ? 'PENDING' : delivery.status },
      replayed: false,
    }, 201)
  })
}
