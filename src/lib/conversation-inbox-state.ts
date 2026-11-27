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
): Promise<void> {
  await tx.enquiryInboxState.updateMany({
    where: {
      enquiryId,
      userId: recipientUserId,
      OR: [{ archivedAt: { not: null } }, { deletedAt: { not: null } }],
    },
    data: { archivedAt: null, deletedAt: null },
  })
}

export async function restoreWholesaleInboxForIncoming(
  tx: Transaction,
  conversationId: string,
  recipientUserId: string,
): Promise<void> {
  await tx.wholesaleConversationInboxState.updateMany({
    where: {
      conversationId,
      userId: recipientUserId,
      OR: [{ archivedAt: { not: null } }, { deletedAt: { not: null } }],
    },
    data: { archivedAt: null, deletedAt: null },
  })
}
