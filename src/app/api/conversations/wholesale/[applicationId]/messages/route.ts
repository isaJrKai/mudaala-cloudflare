import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { canSendWholesaleConversation, wholesaleConversationRole } from '@/lib/wholesale-conversations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ applicationId: string }> }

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
  events: Array<{ id: string; eventType: string; message: string | null; actorId: string | null; createdAt: Date }>,
  retailerId: string,
  wholesalerId: string,
  userId: string,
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

export async function GET(_request: Request, context: Context) {
  return route(async () => {
    const user = await requireUser()
    const { applicationId } = await context.params
    const conversation = await loadConversation(applicationId, user.id)
    if (!conversation) throw new ApiError(404, 'This supplier conversation was not found.')

    const application = conversation.application
    const role = wholesaleConversationRole(user.id, application.retailerId, application.programme.wholesalerId)
    if (!role) throw new ApiError(404, 'This supplier conversation was not found.')
    if (role === 'WHOLESALER') await requireSeller()

    const [messages, events] = await Promise.all([
      db.wholesaleConversationMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: { id: true, body: true, senderUserId: true, createdAt: true },
      }),
      db.retailerApplicationEvent.findMany({
        where: { applicationId, visibility: 'PUBLIC' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: { id: true, eventType: true, message: true, actorId: true, createdAt: true },
      }),
    ])

    const entries = toThreadEntries(
      messages.reverse(),
      events.reverse(),
      application.retailerId,
      application.programme.wholesalerId,
      user.id,
    )
    return jsonOk({
      messages: entries,
      canSend: canSendWholesaleConversation(application.status, application.partnership?.status ?? null),
      readOnly: !canSendWholesaleConversation(application.status, application.partnership?.status ?? null),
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
        await tx.wholesaleConversation.update({
          where: { id: conversation.id },
          data: { lastMessageAt: message.createdAt },
        })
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
