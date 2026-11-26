import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { processEnquiryMessageDelivery } from '@/lib/enquiry-delivery'

type Params = { params: Promise<{ id: string }> }

async function findParticipantConversation(id: string, userId: string) {
  return db.conversation.findFirst({
    where: {
      id,
      participants: { some: { userId, leftAt: null } },
    },
    select: {
      id: true,
      kind: true,
      status: true,
      enquiry: {
        select: {
          id: true,
          merchantId: true,
          shopperId: true,
          contactChannel: true,
          listing: { select: { title: true } },
        },
      },
      participants: {
        where: { leftAt: null },
        select: { userId: true, role: true },
      },
    },
  })
}

export async function GET(_request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const conversation = await findParticipantConversation(id, user.id)
    if (!conversation) throw new ApiError(404, 'Conversation not found.')

    const messages = await db.conversationMessage.findMany({
      where: { conversationId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
      select: {
        id: true,
        senderUserId: true,
        senderType: true,
        messageType: true,
        body: true,
        createdAt: true,
        legacyEnquiryMessage: { select: { deliveryStatus: true } },
      },
    })
    return jsonOk({
      messages: messages.map((message) => ({
        id: message.id,
        senderUserId: message.senderUserId,
        senderType: message.senderType,
        messageType: message.messageType,
        body: message.body,
        createdAt: message.createdAt,
        deliveryStatus: message.legacyEnquiryMessage?.deliveryStatus ?? 'SENT',
      })),
    })
  })
}

export async function POST(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const limit = await hit('conversation:message:user:' + user.id, 20, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You are sending messages too quickly. Please wait a few minutes.')
    const body = await parseBody(request, z.object({ message: z.string().trim().min(1).max(1200) }))

    const conversation = await findParticipantConversation(id, user.id)
    if (!conversation || conversation.participants.every((participant) => participant.userId !== user.id)) {
      throw new ApiError(404, 'Conversation not found.')
    }
    if (conversation.status !== 'OPEN') throw new ApiError(409, 'This conversation is closed.')
    const sender = conversation.participants.find((participant) => participant.userId === user.id)
    if (!sender) throw new ApiError(404, 'Conversation not found.')

    if (conversation.kind === 'PRODUCT_ENQUIRY') {
      const enquiry = conversation.enquiry
      if (!enquiry || !['MERCHANT', 'SHOPPER'].includes(sender.role)) {
        throw new ApiError(409, 'This product enquiry is not available for replies.')
      }
      const senderType = sender.role
      const inApp = enquiry.contactChannel === 'WEB'
      const created = await db.$transaction(async (tx) => {
        const legacy = await tx.enquiryMessage.create({
          data: {
            enquiryId: enquiry.id,
            senderType,
            senderUserId: user.id,
            body: body.message,
            // WEB is durable in-app delivery. Telegram-origin conversations
            // continue through the established leased delivery queue.
            deliveryStatus: inApp ? 'SENT' : 'PENDING',
            ...(!inApp ? { nextDeliveryAt: new Date() } : {}),
          },
          select: { id: true, senderType: true, senderUserId: true, body: true, createdAt: true },
        })
        const canonical = await tx.conversationMessage.create({
          data: {
            conversationId: id,
            senderUserId: user.id,
            senderType,
            messageType: 'TEXT',
            body: body.message,
            legacyEnquiryMessageId: legacy.id,
            createdAt: legacy.createdAt,
          },
          select: { id: true, createdAt: true },
        })
        await tx.enquiry.update({ where: { id: enquiry.id }, data: { lastMessageAt: legacy.createdAt } })
        await tx.conversation.update({ where: { id }, data: { lastMessageAt: legacy.createdAt } })
        await tx.conversationParticipant.update({
          where: { conversationId_userId: { conversationId: id, userId: user.id } },
          data: { lastReadAt: legacy.createdAt },
        })
        return { legacyId: legacy.id, id: canonical.id, createdAt: canonical.createdAt }
      })

      const recipientId = senderType === 'MERCHANT' ? enquiry.shopperId : enquiry.merchantId
      if (recipientId) {
        await db.notification.create({
          data: {
            userId: recipientId,
            type: 'NEW_ENQUIRY_MESSAGE',
            category: 'SOCIAL',
            priority: 'NORMAL',
            title: senderType === 'MERCHANT' ? 'New seller reply' : 'New customer message',
            body: (senderType === 'MERCHANT' ? 'The seller replied about ' : 'A customer sent a message about ') + enquiry.listing.title + '.',
            actionUrl: senderType === 'MERCHANT' ? '/#/messages/' + id : '/#/enquiries/' + id,
            actionLabel: 'Open conversation',
            dedupeKey: 'conversation-message:' + created.id,
          },
        }).catch(() => undefined)
      }

      const delivery = inApp
        ? { status: 'SENT' as const }
        : await processEnquiryMessageDelivery(created.legacyId)
      return jsonOk({
        message: {
          id: created.id,
          senderUserId: user.id,
          senderType,
          messageType: 'TEXT',
          body: body.message,
          createdAt: created.createdAt,
          deliveryStatus: delivery.status === 'NOT_CLAIMED' ? 'PENDING' : delivery.status,
        },
      }, 201)
    }

    if (conversation.kind !== 'SHOP' && conversation.kind !== 'WHOLESALE_APPLICATION') {
      throw new ApiError(409, 'This conversation type does not accept messages.')
    }

    const created = await db.$transaction(async (tx) => {
      const message = await tx.conversationMessage.create({
        data: {
          conversationId: id,
          senderUserId: user.id,
          senderType: sender.role,
          messageType: 'TEXT',
          body: body.message,
        },
        select: { id: true, createdAt: true },
      })
      await tx.conversation.update({ where: { id }, data: { lastMessageAt: message.createdAt } })
      await tx.conversationParticipant.update({
        where: { conversationId_userId: { conversationId: id, userId: user.id } },
        data: { lastReadAt: message.createdAt },
      })
      return message
    })

    const recipients = conversation.participants.filter((participant) => participant.userId !== user.id)
    await Promise.all(recipients.map((recipient) => db.notification.create({
      data: {
        userId: recipient.userId,
        type: 'NEW_CONVERSATION_MESSAGE',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: conversation.kind === 'SHOP' ? 'New shop message' : 'New supplier conversation message',
        body: conversation.kind === 'SHOP'
          ? 'A customer sent a private message about your shop.'
          : 'There is a new private message in a supplier application conversation.',
        actionUrl: ['MERCHANT', 'WHOLESALER'].includes(recipient.role) ? '/#/enquiries/' + id : '/#/messages/' + id,
        actionLabel: 'Open conversation',
        dedupeKey: 'conversation-message:' + created.id + ':' + recipient.userId,
      },
    }).catch(() => undefined)))

    return jsonOk({
      message: {
        id: created.id,
        senderUserId: user.id,
        senderType: sender.role,
        messageType: 'TEXT',
        body: body.message,
        createdAt: created.createdAt,
        deliveryStatus: 'SENT',
      },
    }, 201)
  })
}
