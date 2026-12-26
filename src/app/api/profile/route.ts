import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { businessProfileSchema, normalizePhone, type CountryKey } from '@/lib/validation'
import { findProhibitedItem } from '@/lib/constants'
import { db } from '@/lib/db'
import { dispatchNotificationPush } from '@/lib/notification-dispatcher'
import { shopChecklistFor, shopChecklistComplete, generateShopCode } from '@/lib/shop'

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const [profile, pushSubscriptionCount] = await Promise.all([
      db.businessProfile.findUnique({ where: { userId: user.id } }),
      db.pushSubscription.count({ where: { userId: user.id, testPushAcknowledgedAt: { not: null } } }),
    ])
    // Device alerts are part of operating a shop: the seller needs to know
    // when a buyer sends an enquiry or a transaction needs their attention.
    const notificationsReady = profile?.retailStorefrontEnabled === false || pushSubscriptionCount > 0
    const checklist = shopChecklistFor(profile, notificationsReady)
    return jsonOk({ profile, checklist, complete: shopChecklistComplete(checklist) })
  })
}

// Upsert own business profile. The businessName here is the seller's SHOP
// NAME - the name buyers see on every listing. No verification claims are
// made anywhere: the verified flag stays false until a real process exists.
export async function PUT(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const data = await parseBody(request, businessProfileSchema)
    // Shop descriptions are public advertising copy too. Apply the same
    // disease-claim rules used for listings and showrooms before saving them.
    const prohibitedDescription = findProhibitedItem(data.description ?? '')
    if (prohibitedDescription) {
      throw new ApiError(400, prohibitedDescription.message, {
        description: prohibitedDescription.message,
      })
    }

    // Contact numbers follow the account's country.
    const country = (user.country ?? 'UG') as CountryKey
    const phone = normalizePhone(data.phone, country)
    if (!phone) {
      throw new ApiError(400, 'Enter a valid phone number for your country', {
        phone: 'Invalid phone number for your country',
      })
    }
    const whatsapp = data.whatsapp ? normalizePhone(data.whatsapp, country) : null
    if (data.whatsapp && !whatsapp) {
      throw new ApiError(400, 'Enter a valid WhatsApp number for your country', {
        whatsapp: 'Invalid WhatsApp number for your country',
      })
    }

    const existingProfile = await db.businessProfile.findUnique({ where: { userId: user.id }, select: { id: true } })
    const profile = await db.businessProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...data, phone, whatsapp, verified: false, shopCode: await generateShopCode() },
      // On update the shop code is deliberately untouched: it is the shop's
      // permanent identity, never recycled or re-rolled.
      update: { ...data, phone, whatsapp, verified: false },
    })

    if (!existingProfile) {
      const dedupeKey = `growth:welcome:${user.id}`
      const [, welcomeCreated] = await Promise.all([
        db.merchantGrowthEvent.createMany({
          data: [{ userId: user.id, eventType: 'SHOP_CREATED', entityId: profile.id, idempotencyKey: `shop-created:${user.id}` }],
          skipDuplicates: true,
        }),
        db.notification.createMany({
          data: [{
            userId: user.id,
            type: 'GROWTH_WELCOME',
            category: 'GROWTH',
            priority: 'HIGH',
            title: `Welcome to Mudaala, ${profile.businessName}`,
            body: 'Your shop is open. Add or improve your products, upload clear photos and share your shop poster so customers can find you.',
            actionUrl: `/#/shop/${encodeURIComponent(user.id)}`,
            actionLabel: 'Open my shop',
            source: 'SHOP_CREATED',
            dedupeKey,
          }],
          skipDuplicates: true,
        }),
      ])
      if (welcomeCreated.count > 0) {
        const welcome = await db.notification.findUnique({
          where: { userId_dedupeKey: { userId: user.id, dedupeKey } },
          select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true },
        })
        if (welcome) await dispatchNotificationPush(user.id, welcome, 'shop-welcome')
      }
    }
    return jsonOk({ profile })
  })
}
