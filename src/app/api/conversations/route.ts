import { Prisma } from '@prisma/client'
import { ApiError, jsonOk, requireSeller, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { canSendWholesaleConversation } from '@/lib/wholesale-conversations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PAGE_SIZE = 40

type InboxCursor = { at: Date; key: string }
type ProductInboxRow = {
  id: string
  status: string
  followUpConsentAt: Date | null
  merchantId: string
  shopperId: string | null
  listingId: string
  listingTitle: string
  listingStatus: string
  sellerPhone: string
  shopName: string | null
  shopPhotoUrl: string | null
  shopperName: string | null
  shopperPhotoUrl: string | null
  shopperShopName: string | null
  shopperShopPhotoUrl: string | null
  messageBody: string | null
  messageSenderType: string | null
  messageCreatedAt: Date | null
  messageDeliveryStatus: string | null
  lastMessageAt: Date
}

function readCursor(value: string | null): InboxCursor | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { at?: unknown; key?: unknown }
    if (typeof parsed.at !== 'string' || typeof parsed.key !== 'string' || !/^[PW]:[A-Za-z0-9_-]{2,128}$/.test(parsed.key)) {
      throw new Error('invalid cursor')
    }
    const at = new Date(parsed.at)
    if (!Number.isFinite(at.getTime())) throw new Error('invalid cursor date')
    return { at, key: parsed.key }
  } catch {
    throw new ApiError(400, 'This conversation page link is invalid. Refresh your inbox.')
  }
}

function encodeCursor(item: { lastMessageAt: Date | string; cursorKey: string }): string {
  return Buffer.from(JSON.stringify({
    at: new Date(item.lastMessageAt).toISOString(),
    key: item.cursorKey,
  }), 'utf8').toString('base64url')
}

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const url = new URL(request.url)
    const rawLimit = Number(url.searchParams.get('limit') ?? PAGE_SIZE)
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(PAGE_SIZE, rawLimit)) : PAGE_SIZE
    const cursor = readCursor(url.searchParams.get('cursor'))

    const productCursor = cursor
      ? Prisma.sql`AND (
          e."lastMessageAt" < ${cursor.at}
          OR (e."lastMessageAt" = ${cursor.at} AND ('P:' || e."id") < ${cursor.key})
        )`
      : Prisma.empty

    // Keep this to one indexed SQL query with a lateral latest-message lookup.
    // Do not build nested per-enquiry message arrays in the Worker.
    const productRows = await db.$queryRaw<ProductInboxRow[]>(Prisma.sql`
      SELECT
        e."id", e."status", e."followUpConsentAt", e."merchantId", e."shopperId",
        e."listingId", l."title" AS "listingTitle", l."status" AS "listingStatus",
        l."contactPhone" AS "sellerPhone", bp."businessName" AS "shopName", bp."photoUrl" AS "shopPhotoUrl",
        shopper."name" AS "shopperName", shopperProfile."photoUrl" AS "shopperPhotoUrl",\n        shopperProfile."businessName" AS "shopperShopName", shopperProfile."photoUrl" AS "shopperShopPhotoUrl",
        latest."body" AS "messageBody", latest."senderType" AS "messageSenderType",
        latest."createdAt" AS "messageCreatedAt",
        latest."deliveryStatus" AS "messageDeliveryStatus", e."lastMessageAt"
      FROM "Enquiry" e
      INNER JOIN "Listing" l ON l."id" = e."listingId"
      INNER JOIN "User" merchant ON merchant."id" = e."merchantId"
      LEFT JOIN "BusinessProfile" bp ON bp."userId" = merchant."id"
      LEFT JOIN "User" shopper ON shopper."id" = e."shopperId"
      LEFT JOIN "BusinessProfile" shopperProfile ON shopperProfile."userId" = shopper."id"
      LEFT JOIN LATERAL (
        SELECT m."body", m."senderType", m."createdAt", m."deliveryStatus"
        FROM "EnquiryMessage" m
        WHERE m."enquiryId" = e."id"
        ORDER BY m."createdAt" DESC, m."id" DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE (e."merchantId" = ${user.id} OR e."shopperId" = ${user.id})
      ${productCursor}
      ORDER BY e."lastMessageAt" DESC, ('P:' || e."id") DESC
      LIMIT ${limit + 1}
    `)

    const programme = await db.wholesaleProgramme.findUnique({
      where: { wholesalerId: user.id },
      select: { id: true },
    })
    if (programme) await requireSeller()

    const wholesaleCursor = cursor ? {
      OR: [
        { lastMessageAt: { lt: cursor.at } },
        ...(cursor.key.startsWith('W:')
          ? [{ lastMessageAt: cursor.at, id: { lt: cursor.key.slice(2) } }]
          : []),
      ],
    } : undefined

    const wholesaleThreads = await db.wholesaleConversation.findMany({
      where: {
        application: {
          is: {
            OR: [
              { retailerId: user.id },
              { programme: { is: { wholesalerId: user.id } } },
            ],
          },
        },
        ...(wholesaleCursor ? { AND: [wholesaleCursor] } : {}),
      },
      include: {
        application: {
          select: {
            id: true,
            status: true,
            retailerId: true,
            businessNameSnapshot: true,
            retailer: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true } } } },
            programme: {
              select: {
                id: true,
                title: true,
                wholesalerId: true,
                wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true } } } },
              },
            },
            partnership: { select: { status: true } },
            events: {
              where: { visibility: 'PUBLIC' },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { eventType: true, message: true, createdAt: true },
            },
          },
        },
        messages: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { body: true, senderUserId: true, createdAt: true },
        },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })

    const productItems = productRows.map((item) => {
      const isShopper = item.shopperId === user.id
      return {
        cursorKey: 'P:' + item.id,
        id: item.id,
        kind: 'PRODUCT_ENQUIRY' as const,
        status: item.status,
        role: isShopper ? 'SHOPPER' as const : 'MERCHANT' as const,
        contextRole: null,
        contextLabel: 'Product enquiry',
        listing: { id: item.listingId, title: item.listingTitle, status: item.listingStatus },
        shopName: item.shopName || 'Mudaala shop',
        counterpart: isShopper
          ? { id: item.merchantId, name: item.shopName?.trim() || 'Mudaala shop', photoUrl: item.shopPhotoUrl, profileHref: `#/shop/${encodeURIComponent(item.merchantId)}`, profileType: 'SHOP' as const }
          : { id: item.shopperId, name: item.shopperShopName?.trim() || item.shopperName || 'Customer', photoUrl: item.shopperPhotoUrl, profileHref: item.shopperShopName ? `#/shop/${encodeURIComponent(item.shopperId ?? '')}` : null, profileType: item.shopperShopName ? 'SHOP' as const : 'MEMBER' as const },
        sellerPhone: isShopper ? item.sellerPhone : null,
        followUpConsentAt: item.followUpConsentAt,
        lastMessage: item.messageBody === null ? null : {
          body: item.messageBody,
          senderType: item.messageSenderType,
          createdAt: item.messageCreatedAt,
          deliveryStatus: item.messageDeliveryStatus,
        },
        lastMessageAt: item.lastMessageAt,
        canSend: item.status === 'OPEN',
        applicationStatus: null,
        partnershipStatus: null,
      }
    })

    const wholesaleItems = wholesaleThreads.map((thread) => {
      const application = thread.application
      const role = application.retailerId === user.id ? 'RETAILER' as const : 'WHOLESALER' as const
      const contextRole = role
      const otherPartyName = role === 'RETAILER'
        ? application.programme.wholesaler.profile?.businessName?.trim() || application.programme.wholesaler.name
        : application.businessNameSnapshot
      const latestMessage = thread.messages[0]
      const latestEvent = application.events[0]
      const messageIsLatest = Boolean(
        latestMessage && (!latestEvent || latestMessage.createdAt.getTime() >= latestEvent.createdAt.getTime()),
      )
      const lastMessage = messageIsLatest && latestMessage
        ? {
            body: latestMessage.body,
            senderType: latestMessage.senderUserId === user.id ? (role === 'RETAILER' ? 'SHOPPER' : 'MERCHANT') : (role === 'RETAILER' ? 'MERCHANT' : 'SHOPPER'),
            createdAt: latestMessage.createdAt,
            deliveryStatus: 'SENT',
          }
        : latestEvent
          ? {
              body: latestEvent.message || latestEvent.eventType.replace(/_/g, ' ').toLowerCase(),
              senderType: 'SYSTEM',
              createdAt: latestEvent.createdAt,
              deliveryStatus: 'SENT',
            }
          : latestMessage
            ? {
                body: latestMessage.body,
                senderType: latestMessage.senderUserId === user.id ? (role === 'RETAILER' ? 'SHOPPER' : 'MERCHANT') : (role === 'RETAILER' ? 'MERCHANT' : 'SHOPPER'),
                createdAt: latestMessage.createdAt,
                deliveryStatus: 'SENT',
              }
            : null
      return {
        cursorKey: 'W:' + thread.id,
        id: application.id,
        kind: 'WHOLESALE_APPLICATION' as const,
        status: application.status,
        role: role === 'RETAILER' ? 'SHOPPER' as const : 'MERCHANT' as const,
        contextRole,
        contextLabel: application.partnership ? 'Wholesale partnership' : 'Retailer application',
        listing: { id: application.id, title: application.programme.title, status: application.status },
        shopName: otherPartyName,
        counterpart: role === 'RETAILER'
          ? { id: application.programme.wholesaler.id, name: otherPartyName, photoUrl: application.programme.wholesaler.profile?.photoUrl ?? null, profileHref: `#/shop/${encodeURIComponent(application.programme.wholesaler.id)}`, profileType: 'SHOP' as const }
          : { id: application.retailerId, name: otherPartyName, photoUrl: application.retailer.profile?.photoUrl ?? null, profileHref: application.retailer.profile?.businessName ? `#/shop/${encodeURIComponent(application.retailerId)}` : null, profileType: application.retailer.profile?.businessName ? 'SHOP' as const : 'MEMBER' as const },
        sellerPhone: null,
        followUpConsentAt: null,
        lastMessage,
        lastMessageAt: thread.lastMessageAt,
        canSend: canSendWholesaleConversation(application.status, application.partnership?.status ?? null),
        applicationStatus: application.status,
        partnershipStatus: application.partnership?.status ?? null,
      }
    })

    const all = [...productItems, ...wholesaleItems].sort((a, b) => {
      const activity = new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      if (activity !== 0) return activity
      return b.cursorKey.localeCompare(a.cursorKey)
    })
    const hasMore = all.length > limit
    const page = all.slice(0, limit)
    const last = page.at(-1)
    const nextCursor = hasMore && last ? encodeCursor(last) : null
    return jsonOk({ conversations: page.map(({ cursorKey: _cursorKey, ...item }) => item), nextCursor })
  })
}
