import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { processEnquiryMessageDelivery } from '@/lib/enquiry-delivery'
import { ensureEnquiryConversation, mirrorEnquiryMessage } from '@/lib/conversation-persistence'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }


export async function GET(_request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const enquiry = await db.enquiry.findFirst({
      where: { id, OR: [{ merchantId: user.id }, { shopperId: user.id }] },
      select: { id: true },
    })
    if (!enquiry) throw new ApiError(404, 'Enquiry not found.')
    const messages = await db.enquiryMessage.findMany({
      where: { enquiryId: id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderType: true, body: true, deliveryStatus: true, createdAt: true },
    })
    return jsonOk({ messages })
  })
}

export async function POST(request: Request, { params }: Params) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await params
    const limit = await hit('enquiry:message:user:' + user.id, 20, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You are sending messages too quickly. Please wait a few minutes.')
    const body = await parseBody(request, z.object({ message: z.string().trim().min(1).max(1200) }))
    const enquiry = await db.enquiry.findFirst({
      where: { id, status: 'OPEN', OR: [{ merchantId: user.id }, { shopperId: user.id }] },
      select: {
        id: true,
        merchantId: true,
        shopperId: true,
        buyerTelegramHash: true,
        contactChannel: true,
        createdAt: true,
        lastMessageAt: true,
        status: true,
        listing: { select: { title: true } },
      },
    })
    if (!enquiry) throw new ApiError(404, 'Open enquiry not found.')
    const senderType = enquiry.merchantId === user.id ? 'MERCHANT' : 'SHOPPER'
    const inApp = enquiry.contactChannel === 'WEB'
    const created = await db.$transaction(async (tx) => {
      const conversation = await ensureEnquiryConversation(tx, enquiry)
      const legacy = await tx.enquiryMessage.create({
        data: {
          enquiryId: id,
          senderType,
          senderUserId: user.id,
          body: body.message,
          // WEB messages are durable in Mudaala. Telegram-origin enquiries
          // still use the existing retry queue as their external transport.
          deliveryStatus: inApp ? 'SENT' : 'PENDING',
          ...(!inApp ? { nextDeliveryAt: new Date() } : {}),
        },
        select: { id: true, senderType: true, senderUserId: true, body: true, createdAt: true },
      })
      const mirrored = await mirrorEnquiryMessage(tx, { ...legacy, enquiryId: id })
      await tx.enquiry.update({ where: { id }, data: { lastMessageAt: legacy.createdAt } })
      return {
        id: legacy.id,
        senderType: legacy.senderType,
        body: legacy.body,
        createdAt: legacy.createdAt,
        conversationId: conversation.id,
        messageId: mirrored?.id ?? legacy.id,
      }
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
          actionUrl: (senderType === 'MERCHANT' ? '/#/messages/' : '/#/enquiries/') + created.conversationId,
          actionLabel: 'Open messages',
          dedupeKey: 'enquiry-message:' + created.id,
        },
      }).catch(() => undefined)
    }

    if (inApp) {
      return jsonOk({ message: { ...created, deliveryStatus: 'SENT' } }, 201)
    }

    const delivery = await processEnquiryMessageDelivery(created.id)
    return jsonOk({ message: { ...created, deliveryStatus: delivery.status === 'NOT_CLAIMED' ? 'PENDING' : delivery.status } }, 201)
  })
}
