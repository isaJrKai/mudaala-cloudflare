import { Prisma } from '@prisma/client'
import { ApiError, jsonOk, requireSeller, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { canSendWholesaleConversation } from '@/lib/wholesale-conversations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PAGE_SIZE = 40
const filters = ['all', 'unread', 'archived', 'needs_reply'] as const
type InboxFilter = typeof filters[number]

type InboxCursor = { at: Date; key: string }
type ProductInboxRow = {
  id: string
  status: string
  contactChannel: string
  followUpConsentAt: Date | null
  merchantId: string
  shopperId: string | null
  listingId: string
  listingTitle: string
  listingStatus: string
  isSellingNowOffer: boolean
  listingPhotos: string
  listingPrice: number | null
  listingCurrency: string
  listingUnit: string | null
  variantSnapshot: unknown
  basketSnapshot: unknown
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
  archivedAt: Date | null
  deletedAt: Date | null
  unreadAt: Date | null
  recordedSaleId: string | null
  recordedSaleStatus: string | null
  recordedSaleAt: Date | null
  recordedSaleBuyerConfirmedAt: Date | null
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

function parsePhotos(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 8) : []
  } catch {
    return []
  }
}

type BasketSnapshotItem = {
  listingId: string
  title: string
  quantity: number
  price: number | null
  currency: string
  unit: string | null
  availabilityStatus: 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'
}

function parseBasketSnapshot(value: unknown): BasketSnapshotItem[] {
  if (!Array.isArray(value)) return []
  const result: BasketSnapshotItem[] = []
  for (const entry of value.slice(0, 20)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const item = entry as Record<string, unknown>
    const availabilityStatus = item.availabilityStatus
    const priceValid = item.price === null || (
      typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0
    )
    if (
      typeof item.listingId !== 'string' || item.listingId.length < 1 || item.listingId.length > 128
      || typeof item.title !== 'string' || item.title.trim().length === 0 || item.title.length > 120
      || typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 99
      || !priceValid
      || typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency)
      || !(item.unit === null || (typeof item.unit === 'string' && item.unit.length <= 24))
      || !['UNKNOWN', 'IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK'].includes(String(availabilityStatus))
    ) continue
    result.push({
      listingId: item.listingId,
      title: item.title,
      quantity: item.quantity,
      price: item.price as number | null,
      currency: item.currency,
      unit: item.unit as string | null,
      availabilityStatus: availabilityStatus as BasketSnapshotItem['availabilityStatus'],
    })
  }
  return result
}

function searchPattern(value: string): string {
  return '%' + value.replace(/[\\%_]/g, (match) => '\\' + match) + '%'
}

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const url = new URL(request.url)
    const rawLimit = Number(url.searchParams.get('limit') ?? PAGE_SIZE)
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(PAGE_SIZE, rawLimit)) : PAGE_SIZE
    const cursor = readCursor(url.searchParams.get('cursor'))
    const filterValue = url.searchParams.get('filter') ?? 'all'
    if (!filters.includes(filterValue as InboxFilter)) throw new ApiError(400, 'Choose a valid inbox filter.')
    const filter = filterValue as InboxFilter
    const search = (url.searchParams.get('q') ?? '').trim().slice(0, 80)
    if (filter === 'needs_reply') await requireSeller()

    const productCursor = cursor
      ? Prisma.sql`AND (
          e."lastMessageAt" < ${cursor.at}
          OR (e."lastMessageAt" = ${cursor.at} AND ('P:' || e."id") < ${cursor.key})
        )`
      : Prisma.empty
    const productStateFilter = filter === 'archived'
      ? Prisma.sql`AND inboxState."archivedAt" IS NOT NULL AND inboxState."deletedAt" IS NULL`
      : filter === 'unread'
        ? Prisma.sql`AND inboxState."archivedAt" IS NULL AND inboxState."deletedAt" IS NULL AND inboxState."unreadAt" IS NOT NULL`
        : filter === 'needs_reply'
          ? Prisma.sql`AND inboxState."archivedAt" IS NULL AND inboxState."deletedAt" IS NULL AND e."merchantId" = ${user.id} AND e."status" = 'OPEN' AND latest."senderType" = 'SHOPPER'`
          : Prisma.sql`AND inboxState."archivedAt" IS NULL AND inboxState."deletedAt" IS NULL`
    const pattern = search ? searchPattern(search) : null
    const productSearch = pattern
      ? Prisma.sql`AND (
          l."title" ILIKE ${pattern} OR
          COALESCE(bp."businessName", '') ILIKE ${pattern} OR
          COALESCE(shopper."name", '') ILIKE ${pattern} OR
          COALESCE(shopperProfile."businessName", '') ILIKE ${pattern} OR
          COALESCE(latest."body", '') ILIKE ${pattern} OR
          COALESCE(latestBasket."basketSnapshot"::text, '') ILIKE ${pattern}
        )`
      : Prisma.empty

    // One bounded product query with indexed participant-state lookup and
    // lateral latest-message lookup. Hidden threads are not read into memory.
    const productRows = await db.$queryRaw<ProductInboxRow[]>(Prisma.sql`
      SELECT
        e."id", e."status", e."contactChannel", e."followUpConsentAt",
        e."merchantId", e."shopperId", e."listingId",
        l."title" AS "listingTitle", l."status" AS "listingStatus",
        EXISTS (SELECT 1 FROM "SellingNowOffer" selling_offer WHERE selling_offer."listingId" = l."id") AS "isSellingNowOffer",
        l."photos" AS "listingPhotos", l."price" AS "listingPrice",
        l."currency" AS "listingCurrency", l."unit" AS "listingUnit",
        e."variantSnapshot",
        latestBasket."basketSnapshot" AS "basketSnapshot",
        l."contactPhone" AS "sellerPhone",
        bp."businessName" AS "shopName", bp."photoUrl" AS "shopPhotoUrl",
        shopper."name" AS "shopperName",
        shopperProfile."photoUrl" AS "shopperPhotoUrl",
        shopperProfile."businessName" AS "shopperShopName",
        shopperProfile."photoUrl" AS "shopperShopPhotoUrl",
        latest."body" AS "messageBody",
        latest."senderType" AS "messageSenderType",
        latest."createdAt" AS "messageCreatedAt",
        latest."deliveryStatus" AS "messageDeliveryStatus",
        e."lastMessageAt",
        inboxState."archivedAt",
        inboxState."deletedAt",
        inboxState."unreadAt",
        latestSale."id" AS "recordedSaleId",
        latestSale."status" AS "recordedSaleStatus",
        latestSale."soldAt" AS "recordedSaleAt",
        latestSale."buyerConfirmedAt" AS "recordedSaleBuyerConfirmedAt"
      FROM "Enquiry" e
      INNER JOIN "Listing" l ON l."id" = e."listingId"
      INNER JOIN "User" merchant ON merchant."id" = e."merchantId"
      LEFT JOIN "BusinessProfile" bp ON bp."userId" = merchant."id"
      LEFT JOIN "User" shopper ON shopper."id" = e."shopperId"
      LEFT JOIN "BusinessProfile" shopperProfile ON shopperProfile."userId" = shopper."id"
      LEFT JOIN "EnquiryInboxState" inboxState
        ON inboxState."enquiryId" = e."id" AND inboxState."userId" = ${user.id}
      LEFT JOIN LATERAL (
        SELECT m."body", m."senderType", m."createdAt", m."deliveryStatus"
        FROM "EnquiryMessage" m
        WHERE m."enquiryId" = e."id"
        ORDER BY m."createdAt" DESC, m."id" DESC
        LIMIT 1
      ) latest ON TRUE
      LEFT JOIN LATERAL (
        SELECT m."basketSnapshot"
        FROM "EnquiryMessage" m
        WHERE m."enquiryId" = e."id" AND m."basketSnapshot" IS NOT NULL
        ORDER BY m."createdAt" DESC, m."id" DESC
        LIMIT 1
      ) latestBasket ON TRUE
      LEFT JOIN LATERAL (
        SELECT s."id", s."status", s."soldAt", s."buyerConfirmedAt"
        FROM "Sale" s
        WHERE s."enquiryId" = e."id" AND s."userId" = e."merchantId"
        ORDER BY s."createdAt" DESC, s."id" DESC
        LIMIT 1
      ) latestSale ON TRUE
      WHERE (e."merchantId" = ${user.id} OR e."shopperId" = ${user.id})
      ${productStateFilter}
      ${productSearch}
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

    const activeWholesaleState: Prisma.WholesaleConversationWhereInput = {
      OR: [
        { inboxStates: { none: { userId: user.id } } },
        { inboxStates: { some: { userId: user.id, archivedAt: null, deletedAt: null } } },
      ],
    }
    const wholesaleStateFilter: Prisma.WholesaleConversationWhereInput = filter === 'archived'
      ? { inboxStates: { some: { userId: user.id, archivedAt: { not: null }, deletedAt: null } } }
      : filter === 'unread'
        ? { inboxStates: { some: { userId: user.id, archivedAt: null, deletedAt: null, unreadAt: { not: null } } } }
        : filter === 'needs_reply'
          ? {
              AND: [
                activeWholesaleState,
                { lastActivityActorUserId: { not: null } },
                { NOT: { lastActivityActorUserId: user.id } },
              ],
            }
          : activeWholesaleState

    const wholesaleSearch: Prisma.WholesaleConversationWhereInput = pattern
      ? {
          OR: [
            {
              application: {
                is: {
                  businessNameSnapshot: { contains: search, mode: 'insensitive' },
                },
              },
            },
            {
              application: {
                is: {
                  programme: {
                    is: {
                      title: { contains: search, mode: 'insensitive' },
                    },
                  },
                },
              },
            },
            {
              application: {
                is: {
                  retailer: {
                    is: {
                      name: { contains: search, mode: 'insensitive' },
                    },
                  },
                },
              },
            },
            {
              application: {
                is: {
                  programme: {
                    is: {
                      wholesaler: {
                        is: {
                          name: { contains: search, mode: 'insensitive' },
                        },
                      },
                    },
                  },
                },
              },
            },
            { messages: { some: { body: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}
    const wholesaleConditions: Prisma.WholesaleConversationWhereInput[] = [
      wholesaleStateFilter,
      ...(cursor ? [wholesaleCursor!] : []),
      ...(pattern ? [wholesaleSearch] : []),
    ]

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
        AND: wholesaleConditions,
      },
      include: {
        inboxStates: {
          where: { userId: user.id },
          take: 1,
          select: { archivedAt: true, deletedAt: true, lastReadAt: true, unreadAt: true },
        },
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
      const basketItems = parseBasketSnapshot(item.basketSnapshot)
      return {
        cursorKey: 'P:' + item.id,
        id: item.id,
        kind: 'PRODUCT_ENQUIRY' as const,
        status: item.status,
        role: isShopper ? 'SHOPPER' as const : 'MERCHANT' as const,
        contextRole: null,
        contextLabel: basketItems.length > 1 ? `Basket enquiry · ${basketItems.length} products` : 'Product enquiry',
        basketItems,
        listing: {
          id: item.listingId,
          title: item.listingTitle,
          status: item.listingStatus,
          isSellingNowOffer: item.isSellingNowOffer,
          photos: parsePhotos(item.listingPhotos),
          currentPrice: item.listingPrice,
          currency: item.listingCurrency,
          unit: item.listingUnit,
          variantSnapshot: item.variantSnapshot,
        },
        contactChannel: item.contactChannel,
        shopName: item.shopName || 'Mudaala shop',
        counterpart: isShopper
          ? { id: item.merchantId, name: item.shopName?.trim() || 'Mudaala shop', photoUrl: item.shopPhotoUrl, profileHref: `#/member/${encodeURIComponent(item.merchantId)}`, profileType: 'SHOP' as const }
          : { id: item.shopperId, name: item.shopperShopName?.trim() || item.shopperName || 'Customer', photoUrl: item.shopperPhotoUrl, profileHref: item.shopperId ? `#/member/${encodeURIComponent(item.shopperId)}` : null, profileType: item.shopperShopName ? 'SHOP' as const : 'MEMBER' as const },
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
        isUnread: Boolean(item.unreadAt),
        isArchived: Boolean(item.archivedAt),
        recordedSale: item.recordedSaleId ? {
          id: item.recordedSaleId,
          status: item.recordedSaleStatus ?? 'COMPLETED',
          soldAt: item.recordedSaleAt?.toISOString() ?? '',
          buyerConfirmedAt: item.recordedSaleBuyerConfirmedAt?.toISOString() ?? null,
        } : null,
        applicationStatus: null,
        partnershipStatus: null,
      }
    })

    const wholesaleItems = wholesaleThreads.map((thread) => {
      const application = thread.application
      const role = application.retailerId === user.id ? 'RETAILER' as const : 'WHOLESALER' as const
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
          : null
      const inboxState = thread.inboxStates[0]
      return {
        cursorKey: 'W:' + thread.id,
        id: application.id,
        kind: 'WHOLESALE_APPLICATION' as const,
        status: application.status,
        role: role === 'RETAILER' ? 'SHOPPER' as const : 'MERCHANT' as const,
        contextRole: role,
        contextLabel: application.partnership ? 'Wholesale partnership' : 'Retailer application',
        listing: { id: application.id, title: application.programme.title, status: application.status, photos: [], currentPrice: null, currency: 'UGX', unit: null, variantSnapshot: null },
        contactChannel: 'WEB',
        shopName: otherPartyName,
        counterpart: role === 'RETAILER'
          ? { id: application.programme.wholesaler.id, name: otherPartyName, photoUrl: application.programme.wholesaler.profile?.photoUrl ?? null, profileHref: `#/member/${encodeURIComponent(application.programme.wholesaler.id)}`, profileType: 'SHOP' as const }
          : { id: application.retailerId, name: otherPartyName, photoUrl: application.retailer.profile?.photoUrl ?? null, profileHref: `#/member/${encodeURIComponent(application.retailerId)}`, profileType: application.retailer.profile?.businessName ? 'SHOP' as const : 'MEMBER' as const },
        sellerPhone: null,
        followUpConsentAt: null,
        lastMessage,
        lastMessageAt: thread.lastMessageAt,
        canSend: canSendWholesaleConversation(application.status, application.partnership?.status ?? null),
        isUnread: Boolean(inboxState?.unreadAt),
        isArchived: Boolean(inboxState?.archivedAt),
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
