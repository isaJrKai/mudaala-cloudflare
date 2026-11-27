import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { wholesaleConversationRole } from '@/lib/wholesale-conversations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const stateSchema = z.object({
  kind: z.enum(['PRODUCT_ENQUIRY', 'WHOLESALE_APPLICATION']),
  id: z.string().trim().min(1).max(128),
  action: z.enum(['MARK_READ', 'MARK_UNREAD', 'ARCHIVE', 'UNARCHIVE', 'DELETE_FROM_INBOX']),
})

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const limit = await hit('conversation:inbox-state:user:' + user.id, 60, 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Please slow down and try again.')

    const input = await parseBody(request, stateSchema)
    const now = new Date()

    if (input.kind === 'PRODUCT_ENQUIRY') {
      const enquiry = await db.enquiry.findFirst({
        where: { id: input.id, OR: [{ merchantId: user.id }, { shopperId: user.id }] },
        select: { id: true },
      })
      if (!enquiry) throw new ApiError(404, 'Conversation not found.')

      const unique = { enquiryId_userId: { enquiryId: input.id, userId: user.id } }
      const values = input.action === 'MARK_READ'
        ? { lastReadAt: now, forceUnreadAt: null }
        : input.action === 'MARK_UNREAD'
          ? { forceUnreadAt: now }
          : input.action === 'ARCHIVE'
            ? { archivedAt: now, deletedAt: null }
            : input.action === 'DELETE_FROM_INBOX'
              ? { deletedAt: now, archivedAt: null }
              : { archivedAt: null, deletedAt: null }
      const state = await db.enquiryInboxState.upsert({
        where: unique,
        create: { enquiryId: input.id, userId: user.id, ...values },
        update: values,
        select: { archivedAt: true, deletedAt: true, lastReadAt: true, forceUnreadAt: true },
      })
      return jsonOk({ kind: input.kind, id: input.id, action: input.action, state })
    }

    const conversation = await db.wholesaleConversation.findFirst({
      where: {
        applicationId: input.id,
        application: {
          is: {
            OR: [
              { retailerId: user.id },
              { programme: { is: { wholesalerId: user.id } } },
            ],
          },
        },
      },
      select: {
        id: true,
        application: { select: { retailerId: true, programme: { select: { wholesalerId: true } } } },
      },
    })
    if (!conversation) throw new ApiError(404, 'Conversation not found.')
    const role = wholesaleConversationRole(user.id, conversation.application.retailerId, conversation.application.programme.wholesalerId)
    if (!role) throw new ApiError(404, 'Conversation not found.')
    if (role === 'WHOLESALER') await requireSeller()

    const unique = { conversationId_userId: { conversationId: conversation.id, userId: user.id } }
    const values = input.action === 'MARK_READ'
      ? { lastReadAt: now, forceUnreadAt: null }
      : input.action === 'MARK_UNREAD'
        ? { forceUnreadAt: now }
        : input.action === 'ARCHIVE'
          ? { archivedAt: now, deletedAt: null }
          : input.action === 'DELETE_FROM_INBOX'
            ? { deletedAt: now, archivedAt: null }
            : { archivedAt: null, deletedAt: null }
    const state = await db.wholesaleConversationInboxState.upsert({
      where: unique,
      create: { conversationId: conversation.id, userId: user.id, ...values },
      update: values,
      select: { archivedAt: true, deletedAt: true, lastReadAt: true, forceUnreadAt: true },
    })
    return jsonOk({ kind: input.kind, id: input.id, action: input.action, state })
  })
}
