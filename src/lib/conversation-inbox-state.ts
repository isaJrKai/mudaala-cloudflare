import type { Prisma } from '@prisma/client'

type Transaction = Prisma.TransactionClient

/**
 * A new incoming human message makes a participant's previously archived or
 * hidden thread visible again. It never changes the other participant's state.
 */
export async function restoreEnquiryInboxForIncoming(
  tx: Transaction,
  enquiryId: string,
  recipientUserId: string,
  receivedAt: Date = new Date(),
): Promise<void> {
  await tx.enquiryInboxState.upsert({
    where: { enquiryId_userId: { enquiryId, userId: recipientUserId } },
    create: { enquiryId, userId: recipientUserId, unreadAt: receivedAt },
    update: { archivedAt: null, deletedAt: null, unreadAt: receivedAt },
  })
}

export async function restoreWholesaleInboxForIncoming(
  tx: Transaction,
  conversationId: string,
  recipientUserId: string,
  receivedAt: Date = new Date(),
): Promise<void> {
  await tx.wholesaleConversationInboxState.upsert({
    where: { conversationId_userId: { conversationId, userId: recipientUserId } },
    create: { conversationId, userId: recipientUserId, unreadAt: receivedAt },
    update: { archivedAt: null, deletedAt: null, unreadAt: receivedAt },
  })
}

export async function restoreWholesaleInboxForApplicationIncoming(
  tx: Transaction,
  applicationId: string,
  recipientUserId: string,
  receivedAt: Date = new Date(),
): Promise<void> {
  const conversation = await tx.wholesaleConversation.findUnique({
    where: { applicationId },
    select: { id: true },
  })
  if (!conversation) return
  await restoreWholesaleInboxForIncoming(tx, conversation.id, recipientUserId, receivedAt)
}
