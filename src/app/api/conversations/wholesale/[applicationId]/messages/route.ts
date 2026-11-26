import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { canSendWholesaleConversation, touchWholesaleConversation, wholesaleConversationRole } from '@/lib/wholesale-conversations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ applicationId: string }> }

type MessageCursor = { at: Date; key: string }
const MESSAGE_PAGE_SIZE = 50

function readMessageCursor(value: string | null): MessageCursor | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { at?: unknown; key?: unknown }
    if (typeof parsed.at !== 'string' || typeof parsed.key !== 'string' || !/^[EM]:[A-Za-z0-9_-]{2,128}$/.test(parsed.key)) {
      throw new Error('invalid cursor')
    }
    const at = new Date(parsed.at)
    if (!Number.isFinite(at.getTime())) throw new Error('invalid cursor date')
    return { at, key: parsed.key }
  } catch {
    throw new ApiError(400, 'This conversation history link is invalid. Refresh the thread.')
  }
}

function encodeMessageCursor(item: { createdAt: Date; cursorKey: string }): string {
  return Buffer.from(JSON.stringify({
    at: item.createdAt.toISOString(),
    key: item.cursorKey,
  }), 'utf8').toString('base64url')
}

// Events sort before messages at the same timestamp in the ascending UI.
// The cursor source prefix keeps pagination stable across the two tables.
function olderTimelineFilter(prefix: 'E:' | 'M:', cursor: MessageCursor | null) {
  if (!cursor) return {}
  const cursorPrefix = cursor.key.slice(0, 2)
  if (prefix < cursorPrefix) return { createdAt: { lte: cursor.at } }
  if (prefix > cursorPrefix) return { createdAt: { lt: cursor.at } }
  return {
    OR: [
      { createdAt: { lt: cursor.at } },
      { createdAt: cursor.at, id: { lt: cursor.key.slice(2) } },
    ],
  }
}

const messageSchema = z.object({
  message: z.string().trim().min(1).max(1200),
  clientMessageId: z.string().uuid(),
})

async function loadConversation(applicationId: string, userId: string) {
  return db.wholesaleConversation.findFirst({
    where: {
      applicationId,
      application: {
        is: {
          OR: [
            { retailerId: userId },
            { programme: { is: { wholesalerId: userId } } },
          ],
        },
      },
    },
    include: {
      application: {
        select: {
          id: true,
          status: true,
          retailerId: true,
          programme: { select: { wholesalerId: true } },
          partnership: { select: { status: true } },
        },
      },
    },
  })
}

function toThreadEntries(
  messages: Array<{ id: string; body: string; senderUserId: string; createdAt: Date }>,
  events: Array<{ id: string; eventType: string; message: string | null; createdAt: Date }>,
  retailerId: string,
) {
  const entries = [
    ...messages.map((message) => ({
      id: message.id,
      senderType: message.senderUserId === retailerId ? 'SHOPPER' as const : 'MERCHANT' as const,
      body: message.body,
      deliveryStatus: 'SENT',
      createdAt: message.createdAt,
      kind: 'MESSAGE' as const,
    })),
    ...events.map((event) => ({
      id: 'event:' + event.id,
      senderType: 'SYSTEM' as const,
      body: event.message || event.eventType.replace(/_/g, ' ').toLowerCase(),
      deliveryStatus: 'SENT',
      createdAt: event.createdAt,
      kind: 'EVENT' as const,
    })),
  ]
  return entries.sort((a, b) => {
    const time = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    if (time !== 0) return time
    return a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)
  })
}

export async function GET(request: Request, context: Context) {
  return route(async () => {
    const user = await requireUser()
    const { applicationId } = await context.params
    const conversation = await loadConversation(applicationId, user.id)
    if (!conversation) throw new ApiError(404, 'This supplier conversation was not found.')

    const application = conversation.application
    const role = wholesaleConversationRole(user.id, application.retailerId, application.programme.wholesalerId)
    if (!role) throw new ApiError(404, 'This supplier conversation was not found.')
    if (role === 'WHOLESALER') await requireSeller()

    const url = new URL(request.url)
    const rawLimit = Number(url.searchParams.get('limit') ?? MESSAGE_PAGE_SIZE)
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(MESSAGE_PAGE_SIZE, rawLimit)) : MESSAGE_PAGE_SIZE
    const cursor = readMessageCursor(url.searchParams.get('cursor'))

    const [messages, events] = await Promise.all([
      db.wholesaleConversationMessage.findMany({
        where: { conversationId: conversation.id, ...olderTimelineFilter('M:', cursor) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: { id: true, body: true, senderUserId: true, createdAt: true },
      }),
      db.retailerApplicationEvent.findMany({
        where: { applicationId, visibility: 'PUBLIC', ...olderTimelineFilter('E:', cursor) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: { id: true, eventType: true, message: true, createdAt: true },
      }),
    ])

    const entries = [
      ...messages.map((message) => ({
        id: message.id,
        cursorKey: 'M:' + message.id,
        senderType: message.senderUserId === application.retailerId ? 'SHOPPER' as const : 'MERCHANT' as const,
        body: message.body,
        deliveryStatus: 'SENT',
        createdAt: message.createdAt,
        kind: 'MESSAGE' as const,
      })),
      ...events.map((event) => ({
        id: 'event:' + event.id,
        cursorKey: 'E:' + event.id,
        senderType: 'SYSTEM' as const,
        body: event.message || event.eventType.replace(/_/g, ' ').toLowerCase(),
        deliveryStatus: 'SENT',
        createdAt: event.createdAt,
        kind: 'EVENT' as const,
      })),
    ].sort((a, b) => {
      const time = b.createdAt.getTime() - a.createdAt.getTime()
      return time || b.cursorKey.localeCompare(a.cursorKey)
    })

    const hasMore = entries.length > limit
    const page = entries.slice(0, limit)
    const oldest = page[page.length - 1]
    const nextCursor = hasMore && oldest ? encodeMessageCursor(oldest) : null
    const canSend = canSendWholesaleConversation(application.status, application.partnership?.status ?? null)
    return jsonOk({
      messages: page.reverse().map(({ cursorKey: _cursorKey, ...item }) => item),
      nextCursor,
      canSend,
      readOnly: !canSend,
    })
  })
}

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const user = await requireUser()
    const { applicationId } = await context.params
    const conversation = await loadConversation(applicationId, user.id)
    if (!conversation) throw new ApiError(404, 'This supplier conversation was not found.')

    const application = conversation.application
    const role = wholesaleConversationRole(user.id, application.retailerId, application.programme.wholesalerId)
    if (!role) throw new ApiError(404, 'This supplier conversation was not found.')
    if (role === 'WHOLESALER') await requireSeller()

    if (!canSendWholesaleConversation(application.status, application.partnership?.status ?? null)) {
      throw new ApiError(409, 'This application or partnership is now read-only. You can still view its conversation history.')
    }

    const limit = await hit('wholesale-conversation:message:user:' + user.id, 20, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You are sending messages too quickly. Please wait a few minutes.')
    const data = await parseBody(request, messageSchema)
    const senderUserId = user.id
    const recipientId = role === 'RETAILER' ? application.programme.wholesalerId : application.retailerId
    const dedupeWhere = {
      conversationId_senderUserId_clientMessageId: {
        conversationId: conversation.id,
        senderUserId,
        clientMessageId: data.clientMessageId,
      },
    }

    try {
      const result = await db.$transaction(async (tx) => {
        const prior = await tx.wholesaleConversationMessage.findUnique({ where: dedupeWhere })
        if (prior) {
          if (prior.body !== data.message) throw new ApiError(409, 'This message reference was already used for different content.')
          return { message: prior, created: false }
        }

        const message = await tx.wholesaleConversationMessage.create({
          data: {
            conversationId: conversation.id,
            senderUserId,
            clientMessageId: data.clientMessageId,
            body: data.message,
          },
          select: { id: true, body: true, senderUserId: true, createdAt: true },
        })
        await touchWholesaleConversation(tx, applicationId, message.createdAt)
        await tx.notification.upsert({
          where: { userId_dedupeKey: { userId: recipientId, dedupeKey: 'wholesale-conversation-message:' + message.id } },
          create: {
            userId: recipientId,
            type: 'WHOLESALE_CONVERSATION_MESSAGE',
            category: 'SOCIAL',
            priority: 'NORMAL',
            title: role === 'RETAILER' ? 'New retailer message' : 'New supplier message',
            body: role === 'RETAILER'
              ? 'A retailer sent you a message about their supplier application.'
              : 'Your supplier sent you a message about your application.',
            actionUrl: '/#/enquiries',
            actionLabel: 'Open conversations',
            dedupeKey: 'wholesale-conversation-message:' + message.id,
          },
          update: {},
        })
        return { message, created: true }
      })

      return jsonOk({
        message: {
          id: result.message.id,
          senderType: role === 'RETAILER' ? 'SHOPPER' : 'MERCHANT',
          body: result.message.body,
          deliveryStatus: 'SENT',
          createdAt: result.message.createdAt,
          kind: 'MESSAGE',
        },
      }, result.created ? 201 : 200)
    } catch (error) {
      // Concurrent retries can race after both observe no prior row. The
      // unique key is the final idempotency guard; return the committed row.
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const prior = await db.wholesaleConversationMessage.findUnique({ where: dedupeWhere })
        if (prior && prior.body === data.message) {
          return jsonOk({
            message: {
              id: prior.id,
              senderType: role === 'RETAILER' ? 'SHOPPER' : 'MERCHANT',
              body: prior.body,
              deliveryStatus: 'SENT',
              createdAt: prior.createdAt,
              kind: 'MESSAGE',
            },
          }, 200)
        }
      }
      throw error
    }
  })
}
