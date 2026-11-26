import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type ConversationInboxRow = {
  id: string
  kind: string
  status: string
  role: string
  lastMessageAt: Date
  title: string
  contextLabel: string
  contextStatus: string | null
  otherPartyName: string
  enquiryId: string | null
  listingId: string | null
  sellerPhone: string | null
  followUpConsentAt: Date | null
  lastBody: string | null
  lastSenderType: string | null
  lastSenderUserId: string | null
  lastMessageType: string | null
  lastCreatedAt: Date | null
  lastDeliveryStatus: string | null
}

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const side = new URL(request.url).searchParams.get('side') === 'outgoing' ? 'outgoing' : 'incoming'
    const roles = side === 'outgoing' ? ['SHOPPER', 'RETAILER'] : ['MERCHANT', 'WHOLESALER']

    // One indexed query for every conversation context. The lateral latest
    // message lookup avoids loading a nested message array per conversation
    // (the previous Enquiry inbox hit Worker CPU limits when it did that).
    const rows = await db.$queryRaw<ConversationInboxRow[]>(Prisma.sql`
      SELECT
        c."id",
        c."kind",
        c."status",
        c."lastMessageAt",
        cp."role",
        CASE
          WHEN c."kind" = 'PRODUCT_ENQUIRY' THEN COALESCE(l."title", 'Product enquiry')
          WHEN c."kind" = 'SHOP' THEN COALESCE(ownerProfile."businessName", 'Shop conversation')
          ELSE COALESCE(wp."title", 'Supplier application')
        END AS "title",
        CASE c."kind"
          WHEN 'PRODUCT_ENQUIRY' THEN 'Product enquiry'
          WHEN 'SHOP' THEN 'Shop message'
          ELSE 'Supplier application'
        END AS "contextLabel",
        CASE
          WHEN c."kind" = 'PRODUCT_ENQUIRY' THEN e."status"
          WHEN c."kind" = 'WHOLESALE_APPLICATION' THEN application."status"
          ELSE c."status"
        END AS "contextStatus",
        CASE
          WHEN cp."role" IN ('SHOPPER','RETAILER') THEN
            CASE
              WHEN c."kind" = 'WHOLESALE_APPLICATION' THEN COALESCE(wholesalerProfile."businessName", wholesaler."name", 'Supplier')
              ELSE COALESCE(ownerProfile."businessName", owner."name", 'Mudaala shop')
            END
          ELSE
            CASE
              WHEN c."kind" = 'WHOLESALE_APPLICATION' THEN COALESCE(application."businessNameSnapshot", retailer."name", 'Retailer')
              WHEN c."shopperId" IS NOT NULL THEN COALESCE(shopper."name", 'Customer')
              ELSE 'Private customer'
            END
        END AS "otherPartyName",
        e."id" AS "enquiryId",
        e."listingId",
        CASE WHEN cp."role" = 'SHOPPER' AND e."shopperId" = ${user.id} THEN l."contactPhone" ELSE NULL END AS "sellerPhone",
        CASE WHEN cp."role" = 'SHOPPER' AND e."shopperId" = ${user.id} THEN e."followUpConsentAt" ELSE NULL END AS "followUpConsentAt",
        latest."body" AS "lastBody",
        latest."senderType" AS "lastSenderType",
        latest."senderUserId" AS "lastSenderUserId",
        latest."messageType" AS "lastMessageType",
        latest."createdAt" AS "lastCreatedAt",
        latest."deliveryStatus" AS "lastDeliveryStatus"
      FROM "ConversationParticipant" cp
      INNER JOIN "Conversation" c ON c."id" = cp."conversationId"
      LEFT JOIN "Enquiry" e ON e."id" = c."enquiryId"
      LEFT JOIN "Listing" l ON l."id" = e."listingId"
      LEFT JOIN "RetailerApplication" application ON application."id" = c."retailerApplicationId"
      LEFT JOIN "WholesaleProgramme" wp ON wp."id" = application."programmeId"
      LEFT JOIN "User" owner ON owner."id" = COALESCE(e."merchantId", c."shopOwnerId")
      LEFT JOIN "BusinessProfile" ownerProfile ON ownerProfile."userId" = owner."id"
      LEFT JOIN "User" shopper ON shopper."id" = COALESCE(e."shopperId", c."shopperId")
      LEFT JOIN "User" wholesaler ON wholesaler."id" = wp."wholesalerId"
      LEFT JOIN "BusinessProfile" wholesalerProfile ON wholesalerProfile."userId" = wholesaler."id"
      LEFT JOIN "User" retailer ON retailer."id" = application."retailerId"
      LEFT JOIN LATERAL (
        SELECT
          cm."body", cm."senderType", cm."senderUserId", cm."messageType", cm."createdAt",
          legacy."deliveryStatus"
        FROM "ConversationMessage" cm
        LEFT JOIN "EnquiryMessage" legacy ON legacy."id" = cm."legacyEnquiryMessageId"
        WHERE cm."conversationId" = c."id"
        ORDER BY cm."createdAt" DESC, cm."id" DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE cp."userId" = ${user.id}
        AND cp."leftAt" IS NULL
        AND cp."role" IN (${Prisma.join(roles)})
      ORDER BY c."lastMessageAt" DESC, c."id" DESC
      LIMIT 100
    `)

    return jsonOk({
      conversations: rows.map((item) => ({
        id: item.id,
        kind: item.kind,
        status: item.status,
        role: item.role,
        title: item.title,
        contextLabel: item.contextLabel,
        contextStatus: item.contextStatus,
        otherPartyName: item.otherPartyName,
        enquiryId: item.enquiryId,
        listingId: item.listingId,
        sellerPhone: item.sellerPhone,
        followUpConsentAt: item.followUpConsentAt,
        lastMessageAt: item.lastMessageAt,
        lastMessage: item.lastBody === null ? null : {
          body: item.lastBody,
          senderType: item.lastSenderType,
          senderUserId: item.lastSenderUserId,
          messageType: item.lastMessageType,
          createdAt: item.lastCreatedAt,
          deliveryStatus: item.lastDeliveryStatus ?? 'SENT',
        },
      })),
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const shopper = await requireUser('Sign in to message this shop')
    const limit = await hit('conversation:create:shop:user:' + shopper.id, 10, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Please wait a few minutes before starting another shop conversation.')

    const data = await parseBody(request, z.object({
      kind: z.literal('SHOP'),
      shopOwnerId: z.string().trim().min(1).max(128),
      message: z.string().trim().min(1).max(1200),
    }))

    const shop = await db.businessProfile.findFirst({
      where: {
        userId: data.shopOwnerId,
        moderationStatus: 'ACTIVE',
        isSeed: false,
        retailStorefrontEnabled: true,
        user: { isSeed: false },
      },
      select: { id: true, userId: true, businessName: true },
    })
    if (!shop) throw new ApiError(404, 'This shop is not currently available.')
    if (shop.userId === shopper.id) throw new ApiError(409, 'You cannot message your own shop.')

    const result = await db.$transaction(async (tx) => {
      const conversation = await tx.conversation.upsert({
        where: { shopOwnerId_shopperId: { shopOwnerId: shop.userId, shopperId: shopper.id } },
        create: {
          kind: 'SHOP',
          status: 'OPEN',
          createdById: shopper.id,
          shopOwnerId: shop.userId,
          shopperId: shopper.id,
        },
        update: { status: 'OPEN' },
        select: { id: true },
      })
      await tx.conversationParticipant.createMany({
        data: [
          { conversationId: conversation.id, userId: shop.userId, role: 'MERCHANT' },
          { conversationId: conversation.id, userId: shopper.id, role: 'SHOPPER' },
        ],
        skipDuplicates: true,
      })
      const message = await tx.conversationMessage.create({
        data: {
          conversationId: conversation.id,
          senderUserId: shopper.id,
          senderType: 'SHOPPER',
          messageType: 'TEXT',
          body: data.message,
        },
        select: { id: true, createdAt: true },
      })
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: message.createdAt },
      })
      return { conversationId: conversation.id, messageId: message.id }
    }, { isolationLevel: 'Serializable' })

    await db.notification.create({
      data: {
        userId: shop.userId,
        type: 'NEW_SHOP_MESSAGE',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: 'New message about your shop',
        body: 'A customer sent a private message about your shop.',
        actionUrl: '/#/enquiries',
        actionLabel: 'Open conversations',
        dedupeKey: 'shop-conversation-message:' + result.messageId,
      },
    }).catch(() => undefined)

    return jsonOk({
      conversationId: result.conversationId,
      shopName: shop.businessName,
    }, 201)
  })
}
