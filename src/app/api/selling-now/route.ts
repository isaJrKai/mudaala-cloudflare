import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { getSessionUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { sanitizePhotos } from '@/lib/listings'
import { CATEGORY_KEYS, findProhibitedItem } from '@/lib/constants'
import {
  diversifySellingNowOffers,
  SELLING_NOW_CANDIDATE_LIMIT,
  SELLING_NOW_FEED_LIMIT,
  SELLING_NOW_MAX_ACTIVE_OFFERS_PER_SELLER,
  SELLING_NOW_MAX_OFFER_LIFETIME_MS,
  SELLING_NOW_PRESENCE_TTL_MS,
} from '@/lib/selling-now'

function parsePhotos(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 1)
      : []
  } catch {
    return []
  }
}

function samePublishIntent(
  existing: { details: string | null; listing: { title: string; price: number | null; photos: string } },
  input: { title: string; price: number; details?: string; photoUrl: string },
): boolean {
  return existing.listing.title === input.title.trim() &&
    existing.listing.price === input.price &&
    (existing.details ?? '') === (input.details?.trim() ?? '') &&
    parsePhotos(existing.listing.photos)[0] === input.photoUrl
}

const publishSchema = z.object({
  clientRequestId: z.string().uuid(),
  title: z.string().trim().min(2).max(80),
  price: z.number().finite().int('Enter a whole amount in Ugandan shillings').positive().max(100_000_000),
  details: z.string().trim().max(140).optional(),
  photoUrl: z.string().trim().min(1).max(500),
})

export async function GET(request: Request) {
  return route(async () => {
    const ip = getClientIp(request)
    const verdict = await hit('selling-now:feed:ip:' + ip, 300, 60_000)
    if (!verdict.ok) {
      throw new ApiError(429, 'You are refreshing the live market too quickly. Please wait a moment.')
    }

    const url = new URL(request.url)
    const county = (url.searchParams.get('county') ?? '').trim().slice(0, 30)
    const category = (url.searchParams.get('category') ?? '').trim().slice(0, 40)
    const now = new Date()
    const [viewer, candidates] = await Promise.all([
      getSessionUser(),
      db.sellingNowOffer.findMany({
        where: {
          status: 'LIVE',
          activeUntil: { gt: now },
          expiresAt: { gt: now },
          listing: {
            country: 'UG',
            ...(county ? { county: { equals: county, mode: 'insensitive' as const } } : {}),
            ...(category ? { category: { equals: category, mode: 'insensitive' as const } } : {}),
          },
        },
        orderBy: [{ lastPushedAt: 'desc' }, { id: 'desc' }],
        take: SELLING_NOW_CANDIDATE_LIMIT,
        select: {
          id: true,
          sellerId: true,
          details: true,
          status: true,
          lastPushedAt: true,
          activeUntil: true,
          expiresAt: true,
          listing: {
            select: { title: true, price: true, currency: true, photos: true, category: true },
          },
          seller: {
            select: {
              name: true,
              isSeed: true,
              suspendedAt: true,
              profile: {
                select: {
                  businessName: true,
                  photoUrl: true,
                  area: true,
                  county: true,
                  moderationStatus: true,
                },
              },
            },
          },
          _count: { select: { likes: true, comments: true } },
        },
      }),
    ])

    const eligible = candidates.filter((item) =>
      !item.seller.isSeed &&
      !item.seller.suspendedAt &&
      item.seller.profile?.moderationStatus === 'ACTIVE' &&
      Boolean(item.seller.profile.businessName),
    )
    const offers = diversifySellingNowOffers(eligible, SELLING_NOW_FEED_LIMIT)
    const likedIds = viewer && offers.length
      ? new Set((await db.sellingNowLike.findMany({
          where: { userId: viewer.id, offerId: { in: offers.map((offer) => offer.id) } },
          select: { offerId: true },
        })).map((item) => item.offerId))
      : new Set<string>()

    return jsonOk({
      offers: offers.map((offer) => ({
        id: offer.id,
        title: offer.listing.title,
        price: offer.listing.price,
        currency: offer.listing.currency,
        photos: parsePhotos(offer.listing.photos),
        details: offer.details,
        category: offer.listing.category,
        shopName: offer.seller.profile!.businessName,
        shopPhotoUrl: offer.seller.profile!.photoUrl,
        area: offer.seller.profile!.area,
        county: offer.seller.profile!.county,
        activeUntil: offer.activeUntil.toISOString(),
        lastPushedAt: offer.lastPushedAt.toISOString(),
        likesCount: offer._count.likes,
        commentsCount: offer._count.comments,
        likedByMe: likedIds.has(offer.id),
        isMine: viewer?.id === offer.sellerId,
      })),
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const seller = await requireSeller('Sign in to start selling')
    if (seller.isSeed || seller.suspendedAt) throw new ApiError(403, 'This account cannot publish a live offer.')

    const body = await parseBody(request, publishSchema)
    const photos = sanitizePhotos([body.photoUrl])
    if (photos.length !== 1) throw new ApiError(400, 'Choose a valid product photo.')
    const prohibited = findProhibitedItem(body.title, body.details ?? '')
    if (prohibited) throw new ApiError(400, prohibited.message)

    const readPrior = () => db.sellingNowOffer.findUnique({
      where: { sellerId_clientRequestId: { sellerId: seller.id, clientRequestId: body.clientRequestId } },
      select: {
        id: true,
        activeUntil: true,
        expiresAt: true,
        details: true,
        listing: { select: { title: true, price: true, photos: true } },
      },
    })
    const existing = await readPrior()
    if (existing) {
      if (!samePublishIntent(existing, body)) {
        throw new ApiError(409, 'This publish reference was already used for a different offer.')
      }
      return jsonOk({
        offerId: existing.id,
        activeUntil: existing.activeUntil.toISOString(),
        expiresAt: existing.expiresAt.toISOString(),
        replayed: true,
      })
    }

    const profile = await db.businessProfile.findUnique({
      where: { userId: seller.id },
      select: {
        businessName: true,
        phone: true,
        whatsapp: true,
        county: true,
        area: true,
        category: true,
        moderationStatus: true,
      },
    })
    if (!profile || profile.moderationStatus !== 'ACTIVE' || !profile.businessName.trim()) {
      throw new ApiError(403, 'Set up an active shop before selling live.')
    }
    if (!profile.county) throw new ApiError(400, 'Add your shop location before selling live.')
    const contactPhone = profile.phone || seller.phone
    if (!contactPhone) throw new ApiError(400, 'Add a shop contact number before selling live.')

    const now = new Date()
    const activeUntil = new Date(now.getTime() + SELLING_NOW_PRESENCE_TTL_MS)
    const expiresAt = new Date(now.getTime() + SELLING_NOW_MAX_OFFER_LIFETIME_MS)
    const category = profile.category && CATEGORY_KEYS.includes(profile.category) ? profile.category : 'other'
    const description = body.details?.trim()
      ? 'Selling Now: ' + body.title.trim() + '. ' + body.details.trim()
      : 'Temporary Selling Now offer for ' + body.title.trim() + '. Contact the shop for details.'

    const ip = getClientIp(request)
    const [ipVerdict, userVerdict] = await Promise.all([
      hit('selling-now:create:ip:' + ip, 100, 24 * 60 * 60 * 1000),
      hit('selling-now:create:user:' + seller.id, 10, 24 * 60 * 60 * 1000),
    ])
    if (!ipVerdict.ok || !userVerdict.ok) {
      throw new ApiError(429, 'You have started several live offers today. Please try again later.')
    }

    try {
      const offer = await db.$transaction(async (tx) => {
        // Serialize offer creation for one shop so simultaneous tabs cannot
        // bypass the active-offer cap.
        await tx.$queryRaw`SELECT "id" FROM "BusinessProfile" WHERE "userId" = ${seller.id} FOR UPDATE`
        const activeCount = await tx.sellingNowOffer.count({
          where: {
            sellerId: seller.id,
            status: 'LIVE',
            activeUntil: { gt: now },
            expiresAt: { gt: now },
          },
        })
        if (activeCount >= SELLING_NOW_MAX_ACTIVE_OFFERS_PER_SELLER) {
          throw new ApiError(409, 'You already have the maximum number of live offers. End one before starting another.')
        }

        const listing = await tx.listing.create({
          data: {
            userId: seller.id,
            type: 'OFFER',
            title: body.title.trim(),
            description,
            category,
            brand: null,
            model: null,
            attributes: undefined,
            price: body.price,
            compareAtPrice: null,
            currency: 'UGX',
            priceNegotiable: false,
            unit: null,
            quantity: null,
            county: profile.county!,
            country: seller.country || 'UG',
            area: profile.area,
            contactPhone,
            contactWhatsapp: profile.whatsapp,
            photos: JSON.stringify(photos),
            photoMetadata: '[]',
            isSeed: false,
            availabilityStatus: 'UNKNOWN',
            status: 'ARCHIVED',
            publishedAt: now,
            refreshedAt: now,
            expiresAt,
          },
          select: { id: true },
        })
        return tx.sellingNowOffer.create({
          data: {
            sellerId: seller.id,
            listingId: listing.id,
            clientRequestId: body.clientRequestId,
            details: body.details?.trim() || null,
            status: 'LIVE',
            lastPushedAt: now,
            lastHeartbeatAt: now,
            activeUntil,
            expiresAt,
          },
          select: { id: true, activeUntil: true, expiresAt: true },
        })
      }, { isolationLevel: 'Serializable' })

      return jsonOk({
        offerId: offer.id,
        activeUntil: offer.activeUntil.toISOString(),
        expiresAt: offer.expiresAt.toISOString(),
        replayed: false,
      }, 201)
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : ''
      if (code === 'P2002' || code === 'P2034') {
        const raced = await readPrior()
        if (raced) {
          if (!samePublishIntent(raced, body)) throw new ApiError(409, 'This publish reference was already used for a different offer.')
          return jsonOk({
            offerId: raced.id,
            activeUntil: raced.activeUntil.toISOString(),
            expiresAt: raced.expiresAt.toISOString(),
            replayed: true,
          })
        }
      }
      throw error
    }
  })
}
