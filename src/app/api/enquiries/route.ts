import { Prisma } from '@prisma/client'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { toScaledInteger } from '@/lib/exact-decimal'
import { isQuantityAllowedForUnit } from '@/lib/quantity-policy'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { restoreEnquiryInboxForIncoming } from '@/lib/conversation-inbox-state'
import { deliverPushNotification } from '@/lib/push-delivery'
import { normalizeTagCode } from '@/lib/shop-tags'
import { initialEnquiryFingerprint } from '@/lib/enquiry-idempotency'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type EnquiryInboxRow = {
  id: string
  status: string
  followUpConsentAt: Date | null
  merchantId: string
  shopperId: string | null
  listingId: string
  listingTitle: string
  listingStatus: string
  listingUnit: string | null
  sellerPhone: string
  shopName: string | null
  messageBody: string | null
  messageSenderType: string | null
  messageCreatedAt: Date | null
  messageDeliveryStatus: string | null
  lastMessageAt: Date
}

export async function GET() {
  return route(async () => {
    const user = await requireUser()

    // Keep the inbox read to one indexed SQL query. Prisma's nested
    // relation include for 100 enquiries caused excessive Worker CPU use
    // when it also built a per-enquiry latest-message relation.
    const rows = await db.$queryRaw<EnquiryInboxRow[]>(Prisma.sql`
      SELECT
        e."id",
        e."status",
        e."followUpConsentAt",
        e."merchantId",
        e."shopperId",
        e."listingId",
        l."title" AS "listingTitle",
        l."status" AS "listingStatus",
        l."unit" AS "listingUnit",
        l."contactPhone" AS "sellerPhone",
        bp."businessName" AS "shopName",
        latest."body" AS "messageBody",
        latest."senderType" AS "messageSenderType",
        latest."createdAt" AS "messageCreatedAt",
        latest."deliveryStatus" AS "messageDeliveryStatus",
        e."lastMessageAt"
      FROM "Enquiry" e
      INNER JOIN "Listing" l ON l."id" = e."listingId"
      INNER JOIN "User" merchant ON merchant."id" = e."merchantId"
      LEFT JOIN "BusinessProfile" bp ON bp."userId" = merchant."id"
      LEFT JOIN LATERAL (
        SELECT m."body", m."senderType", m."createdAt", m."deliveryStatus"
        FROM "EnquiryMessage" m
        WHERE m."enquiryId" = e."id"
        ORDER BY m."createdAt" DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE e."merchantId" = ${user.id} OR e."shopperId" = ${user.id}
      ORDER BY e."lastMessageAt" DESC
      LIMIT 100
    `)

    return jsonOk({ enquiries: rows.map((item) => ({
      id: item.id,
      status: item.status,
      followUpConsentAt: item.followUpConsentAt,
      role: item.merchantId === user.id ? 'MERCHANT' : 'SHOPPER',
      listing: { id: item.listingId, title: item.listingTitle, status: item.listingStatus, unit: item.listingUnit },
      // The seller's phone is revealed only to the buyer who already opened
      // this private enquiry. Merchant inboxes never receive shopper numbers.
      sellerPhone: item.shopperId === user.id ? item.sellerPhone : null,
      shopName: item.shopName || 'Mudaala shop',
      lastMessage: item.messageBody === null ? null : {
        body: item.messageBody,
        senderType: item.messageSenderType,
        createdAt: item.messageCreatedAt,
        deliveryStatus: item.messageDeliveryStatus,
      },
      lastMessageAt: item.lastMessageAt,
    })) })
  })
}

// Create or continue a private, in-app buyer-to-merchant conversation.
// The enquiry is durable even when the merchant is offline; Telegram is not
// required for this channel.
export async function POST(request: Request) {
  return route(async () => {
    const shopper = await requireUser('Sign in to message this seller')
    const body = await parseBody(request, z.object({
      listingId: z.string().trim().min(1).max(128).optional(),
      sellingNowOfferId: z.string().trim().min(1).max(128).optional(),
      clientMessageId: z.string().uuid().optional(),
      sourceTagCode: z.string().trim().max(40).optional(),
      variantId: z.string().trim().min(1).max(128).optional(),
      items: z.array(z.object({
        listingId: z.string().trim().min(1).max(128),
        qty: z.number().finite().positive().max(99).refine((value) => toScaledInteger(value, 3) !== null, 'Quantity must have at most three decimal places'),
      })).min(1).max(20).optional(),
      message: z.string().trim().min(1).max(1200),
    }).refine((value) => Boolean(value.listingId) !== Boolean(value.sellingNowOfferId), {
      message: 'Choose one product or one live offer.',
      path: ['listingId'],
    }))
    const normalizedSourceTagCode = normalizeTagCode(body.sourceTagCode)
    const requestFingerprint = initialEnquiryFingerprint({
      listingId: body.listingId ?? ('selling-now:' + body.sellingNowOfferId),
      sourceTagCode: normalizedSourceTagCode,
      variantId: body.variantId,
      items: body.items,
      message: body.message,
    })
    const findPrior = () => body.clientMessageId
      ? db.enquiryMessage.findUnique({
          where: {
            senderUserId_clientMessageId: {
              senderUserId: shopper.id,
              clientMessageId: body.clientMessageId,
            },
          },
          select: {
            id: true,
            requestFingerprint: true,
            basketSnapshot: true,
            enquiry: {
              select: {
                id: true,
                listingId: true,
                listing: {
                  select: {
                    title: true,
                    user: { select: { profile: { select: { businessName: true } } } },
                  },
                },
              },
            },
          },
        })
      : Promise.resolve(null)
    const replay = async () => {
      const prior = await findPrior()
      if (!prior) return null
      if (!prior.requestFingerprint || prior.requestFingerprint !== requestFingerprint) {
        throw new ApiError(409, 'This request reference was already used for different or unverifiable enquiry details.')
      }
      const basketCount = Array.isArray(prior.basketSnapshot) ? prior.basketSnapshot.length : 0
      return jsonOk({
        enquiry: { id: prior.enquiry.id, listingId: prior.enquiry.listingId, listingTitle: prior.enquiry.listing.title },
        messageId: prior.id,
        shopName: prior.enquiry.listing.user.profile?.businessName || 'Mudaala shop',
        ...(basketCount ? { basketItemCount: basketCount } : {}),
        replayed: true,
      }, 200)
    }
    const priorResponse = await replay()
    if (priorResponse) return priorResponse

    // A replay is resolved before rate limiting, listing availability or thread
    // creation. A committed request remains replayable after expiry/fulfilment.
    const limit = await hit('enquiry:create:user:' + shopper.id, 10, 5 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Please wait a few minutes before sending another enquiry.')
    const enquiryListingSelect = {
      id: true,
      title: true,
      userId: true,
      currency: true,
      price: true,
      unit: true,
      availabilityStatus: true,
      variants: {
        select: {
          id: true,
          label: true,
          options: true,
          sku: true,
          price: true,
          availabilityStatus: true,
          trackInventory: true,
          stockQuantity: true,
        },
      },
      user: { select: { profile: { select: { businessName: true } } } },
    } satisfies Prisma.ListingSelect
    type EnquiryListing = Prisma.ListingGetPayload<{ select: typeof enquiryListingSelect }>
    let listing: EnquiryListing | undefined
    let basketSnapshot: Prisma.InputJsonObject[] | undefined
    let selectedVariant: EnquiryListing['variants'][number] | null = null
    let variantSnapshot: Prisma.InputJsonValue | undefined

    if (body.sellingNowOfferId) {
      if (body.items || body.variantId) {
        throw new ApiError(400, 'A Selling Now offer is contacted individually.')
      }
      const now = new Date()
      const activeOffer = await db.sellingNowOffer.findFirst({
        where: {
          id: body.sellingNowOfferId,
          status: 'LIVE',
          activeUntil: { gt: now },
          expiresAt: { gt: now },
        },
        select: {
          sellerId: true,
          seller: {
            select: {
              isSeed: true,
              suspendedAt: true,
              profile: { select: { moderationStatus: true } },
            },
          },
          listing: { select: enquiryListingSelect },
        },
      })
      if (
        !activeOffer ||
        activeOffer.seller.isSeed ||
        activeOffer.seller.suspendedAt ||
        activeOffer.seller.profile?.moderationStatus !== 'ACTIVE'
      ) {
        throw new ApiError(409, 'This Selling Now offer is no longer available.')
      }
      listing = activeOffer.listing
      if (listing.userId !== activeOffer.sellerId) {
        throw new ApiError(409, 'This selling offer could not be verified.')
      }
    } else {
      const requestItems = body.items ?? [{ listingId: body.listingId!, qty: 1 }]
      if (body.items) {
        if (body.items[0]?.listingId !== body.listingId) {
          throw new ApiError(400, 'The first basket item must match the enquiry product.')
        }
        if (new Set(body.items.map((item) => item.listingId)).size !== body.items.length) {
          throw new ApiError(400, 'Each product can appear only once in a basket enquiry.')
        }
        if (body.variantId) throw new ApiError(400, 'Product options must be enquired about individually.')
      }

      const listings = await db.listing.findMany({
        where: {
          id: { in: requestItems.map((item) => item.listingId) },
          type: 'OFFER',
          status: 'ACTIVE',
          isSeed: false,
          expiresAt: { gt: new Date() },
        },
        select: enquiryListingSelect,
      })
      if (listings.length !== requestItems.length) {
        throw new ApiError(409, 'One or more products are no longer available. Refresh your basket and try again.')
      }
      const listingsById = new Map(listings.map((item) => [item.id, item] as const))
      for (const item of requestItems) {
        const product = listingsById.get(item.listingId)
        if (!product || !isQuantityAllowedForUnit(item.qty, product.unit)) {
          throw new ApiError(400, 'Use a whole quantity for ' + (product?.unit || 'this product') + '.')
        }
      }
      listing = listingsById.get(body.listingId!)
      if (!listing) throw new ApiError(404, 'This product is no longer available.')
      if (new Set(listings.map((item) => item.userId)).size !== 1) {
        throw new ApiError(409, 'A basket enquiry can include products from only one shop.')
      }

      if (body.items) {
        basketSnapshot = requestItems.map((item) => {
          const product = listingsById.get(item.listingId)!
          return {
            listingId: product.id,
            title: product.title,
            quantity: item.qty,
            price: product.price,
            currency: product.currency,
            unit: product.unit,
            availabilityStatus: product.availabilityStatus,
          }
        }) as Prisma.InputJsonObject[]
      }

      selectedVariant = body.variantId
        ? listing.variants.find((variant) => variant.id === body.variantId) ?? null
        : null
      if (body.variantId && !selectedVariant) throw new ApiError(400, 'Choose a valid option for this product.')
      if (selectedVariant?.availabilityStatus === 'OUT_OF_STOCK' || (selectedVariant?.trackInventory && (selectedVariant.stockQuantity ?? 0) <= 0)) {
        throw new ApiError(409, 'That option is currently out of stock.')
      }
      variantSnapshot = selectedVariant ? {
        id: selectedVariant.id,
        label: selectedVariant.label,
        options: selectedVariant.options,
        sku: selectedVariant.sku,
        price: selectedVariant.price ?? listing.price ?? null,
        currency: listing.currency,
        unit: listing.unit,
        trackInventory: selectedVariant.trackInventory,
        stockQuantity: selectedVariant.stockQuantity,
        availabilityStatus: selectedVariant.availabilityStatus,
      } as Prisma.InputJsonValue : undefined
    }

    if (!listing) throw new ApiError(404, 'This product is no longer available.')
    if (listing.userId === shopper.id) throw new ApiError(409, 'You cannot send an enquiry to your own shop.')
    if (!listing.user.profile) throw new ApiError(409, 'This seller does not have an active shop.')

    const cookieStore = await cookies()
    const referralCode = cookieStore.get('mudaala_mvp_referral')?.value
    const affiliateReferral = referralCode ? await db.affiliateReferral.findFirst({
      where: {
        code: referralCode,
        partnership: {
          mvpId: { not: shopper.id },
          status: 'APPROVED',
          offer: {
            listingId: listing.id,
            merchantId: listing.userId,
            status: 'ACTIVE',
            AND: [
              { OR: [{ startsAt: null }, { startsAt: { lte: new Date() } }] },
              { OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
            ],
          },
        },
      },
      select: { id: true },
    }) : null

    let created: {
      enquiryId: string
      messageId: string
      notification: { id: string; userId: string; title: string; body: string; actionUrl: string | null; actionLabel: string | null; priority: string }
    }
    try {
      created = await db.$transaction(async (tx) => {
      // A client-supplied code is only a hint. Attribute it only when the
      // active tag is owned by the exact merchant who owns this listing.
      const sourceTag = normalizedSourceTagCode
        ? await tx.shopTag.findFirst({
            where: { tagCode: normalizedSourceTagCode, ownerId: listing.userId, status: 'ACTIVE' },
            select: { id: true },
          })
        : null

      let enquiry = await tx.enquiry.findFirst({
        where: {
          listingId: listing.id,
          merchantId: listing.userId,
          shopperId: shopper.id,
          status: 'OPEN',
          contactChannel: 'WEB',
        },
        select: { id: true, sourceTagId: true },
      })
      if (!enquiry) {
        enquiry = await tx.enquiry.create({
          data: {
            listingId: listing.id,
            merchantId: listing.userId,
            shopperId: shopper.id,
            contactChannel: 'WEB',
            ...(sourceTag ? { sourceTagId: sourceTag.id } : {}),
            ...(affiliateReferral ? { affiliateReferralId: affiliateReferral.id } : {}),
            ...(selectedVariant ? { variantId: selectedVariant.id, variantSnapshot } : {}),
          },
          select: { id: true, sourceTagId: true },
        })
      } else if (sourceTag && !enquiry.sourceTagId) {
        // First valid physical touch wins. Later visits cannot overwrite it.
        enquiry = await tx.enquiry.update({
          where: { id: enquiry.id },
          data: { sourceTagId: sourceTag.id },
          select: { id: true, sourceTagId: true },
        })
      }

      const message = await tx.enquiryMessage.create({
        data: {
          enquiryId: enquiry.id,
          senderType: 'SHOPPER',
          senderUserId: shopper.id,
          ...(body.clientMessageId ? { clientMessageId: body.clientMessageId, requestFingerprint } : {}),
          body: body.message + (selectedVariant
            ? '\n\nSelected option: ' + selectedVariant.label + (selectedVariant.sku ? ' · SKU ' + selectedVariant.sku : '') + ' · Price: ' + (selectedVariant.price ?? listing.price ?? 'Ask seller') + ' ' + listing.currency + (listing.unit ? ' per ' + listing.unit : '')
            : ''),
          ...(basketSnapshot ? { basketSnapshot } : {}),
          // For WEB, SENT means durably accepted into the Mudaala thread;
          // it does not claim that the merchant has read the message.
          deliveryStatus: 'SENT',
        },
        select: { id: true, createdAt: true },
      })
      await tx.enquiry.update({
        where: { id: enquiry.id },
        data: {
          lastMessageAt: message.createdAt,
          ...(affiliateReferral ? { affiliateReferralId: affiliateReferral.id } : {}),
          variantId: selectedVariant?.id ?? null,
          variantSnapshot: selectedVariant ? variantSnapshot : Prisma.DbNull,
        },
      })
      await restoreEnquiryInboxForIncoming(tx, enquiry.id, listing.userId, message.createdAt)
      const notification = await tx.notification.create({
        data: {
          userId: listing.userId,
          type: 'NEW_ENQUIRY',
          category: 'SOCIAL',
          priority: 'HIGH',
          title: 'New customer enquiry',
          body: body.items && body.items.length > 1
            ? shopper.name + ' sent a basket enquiry for ' + body.items.length + ' products.'
            : shopper.name + ' sent a message about ' + listing.title + '.',
          listingId: listing.id,
          actionUrl: '/#/enquiries',
          actionLabel: 'Open enquiry',
          dedupeKey: 'enquiry-message:' + message.id,
        },
        select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true },
      })
      return { enquiryId: enquiry.id, messageId: message.id, notification }
      }, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (body.clientMessageId && typeof error === 'object' && error !== null && 'code' in error
        && (error.code === 'P2002' || error.code === 'P2034')) {
        const racedResponse = await replay()
        if (racedResponse) return racedResponse
      }
      throw error
    }

    await deliverPushNotification(listing.userId, created.notification).catch((error) =>
      console.warn('[notifications] new enquiry push delivery failed', error instanceof Error ? error.message : 'unknown error'),
    )

    return jsonOk({
      enquiry: { id: created.enquiryId, listingId: listing.id, listingTitle: listing.title },
      messageId: created.messageId,
      shopName: listing.user.profile.businessName || 'Mudaala shop',
      ...(basketSnapshot ? { basketItemCount: basketSnapshot.length } : {}),
      replayed: false,
    }, 201)
  })
}
