import { Prisma } from '@prisma/client'

type Transaction = Prisma.TransactionClient

type EnquiryContext = {
  id: string
  merchantId: string
  shopperId: string | null
  status?: string
  createdAt?: Date
  lastMessageAt?: Date
}

type LegacyEnquiryMessage = {
  id: string
  enquiryId: string
  senderUserId: string | null
  senderType: string
  body: string
  createdAt: Date
}

function conversationStatus(status: string | undefined): 'OPEN' | 'RESOLVED' | 'CLOSED' {
  if (status === 'RESOLVED') return 'RESOLVED'
  if (status === 'CANCELLED') return 'CLOSED'
  return 'OPEN'
}

/** Ensure a product Enquiry has one shared conversation and its real participants. */
export async function ensureEnquiryConversation(tx: Transaction, enquiry: EnquiryContext) {
  const createdAt = enquiry.createdAt ?? new Date()
  const lastMessageAt = enquiry.lastMessageAt ?? createdAt
  const conversation = await tx.conversation.upsert({
    where: { enquiryId: enquiry.id },
    create: {
      kind: 'PRODUCT_ENQUIRY',
      status: conversationStatus(enquiry.status),
      createdById: enquiry.shopperId ?? enquiry.merchantId,
      enquiryId: enquiry.id,
      lastMessageAt,
      createdAt,
    },
    update: {
      status: conversationStatus(enquiry.status),
    },
    select: { id: true },
  })
  await tx.conversation.updateMany({
    where: { id: conversation.id, lastMessageAt: { lt: lastMessageAt } },
    data: { lastMessageAt },
  })

  await tx.conversationParticipant.createMany({
    data: [
      { conversationId: conversation.id, userId: enquiry.merchantId, role: 'MERCHANT', joinedAt: createdAt },
      ...(enquiry.shopperId
        ? [{ conversationId: conversation.id, userId: enquiry.shopperId, role: 'SHOPPER', joinedAt: createdAt }]
        : []),
    ],
    skipDuplicates: true,
  })
  return conversation
}

/** Mirror one durable legacy enquiry message without copying Telegram identities. */
export async function mirrorEnquiryMessage(tx: Transaction, message: LegacyEnquiryMessage) {
  const conversation = await tx.conversation.findUnique({
    where: { enquiryId: message.enquiryId },
    select: { id: true },
  })
  if (!conversation) return null

  const mirrored = await tx.conversationMessage.upsert({
    where: { legacyEnquiryMessageId: message.id },
    create: {
      conversationId: conversation.id,
      senderUserId: message.senderUserId,
      senderType: message.senderType,
      messageType: 'TEXT',
      body: message.body,
      legacyEnquiryMessageId: message.id,
      createdAt: message.createdAt,
    },
    update: {},
    select: { id: true, conversationId: true },
  })
  await tx.conversation.updateMany({
    where: { id: conversation.id, lastMessageAt: { lt: message.createdAt } },
    data: { lastMessageAt: message.createdAt },
  })
  return mirrored
}

/** Mirror only public wholesale application events as read-only system history. */
export async function appendPublicRetailerApplicationEvent(
  tx: Transaction,
  event: {
    id: string
    applicationId: string
    actorId: string | null
    eventType: string
    message: string | null
    visibility: string
    createdAt: Date
  },
) {
  if (event.visibility !== 'PUBLIC') return null
  const conversation = await tx.conversation.findUnique({
    where: { retailerApplicationId: event.applicationId },
    select: { id: true },
  })
  if (!conversation) return null

  const mirrored = await tx.conversationMessage.upsert({
    where: { legacyRetailerApplicationEventId: event.id },
    create: {
      conversationId: conversation.id,
      senderUserId: event.actorId,
      senderType: 'SYSTEM',
      messageType: 'SYSTEM',
      body: event.message?.trim() || event.eventType,
      legacyRetailerApplicationEventId: event.id,
      createdAt: event.createdAt,
    },
    update: {},
    select: { id: true, conversationId: true },
  })
  await tx.conversation.updateMany({
    where: { id: conversation.id, lastMessageAt: { lt: event.createdAt } },
    data: { lastMessageAt: event.createdAt },
  })
  return mirrored
}
