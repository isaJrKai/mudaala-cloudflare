import { createHash, timingSafeEqual } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { headers } from 'next/headers'
import { route, jsonError, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'
import { activeListingEligibilityWhere } from '@/lib/listing-visibility'
import { productPostGapStage, recommendMerchantActions } from '@/lib/merchant-growth'
import { deliverPushNotification, PUSH_DELIVERY_MAX_ATTEMPTS, PUSH_DELIVERY_RETRY_DELAY_MS } from '@/lib/push-delivery'
import { GROWTH_COACH_DAILY_CAP, GROWTH_COACH_INACTIVITY_HOURS, GROWTH_COACH_SCHEDULED_HOURS, canCreateGrowthCoachNotification, isGrowthCoachQuietHour } from '@/lib/growth-coach-policy'

const SCHEDULED_HOURS = new Set<number>(GROWTH_COACH_SCHEDULED_HOURS)
const INACTIVITY_HOURS: number[] = [...GROWTH_COACH_INACTIVITY_HOURS]
const MERCHANT_BATCH_SIZE = 50
const SNOOZE_BATCH_SIZE = 100
const PUSH_RETRY_BATCH_SIZE = 100
const GROWTH_CURSOR_KEY = 'growth-coach:merchant-cursor:v1'

function secretMatches(presented: string | null, configured: string | undefined): boolean {
  if (!configured || !presented) return false
  const a = createHash('sha256').update(presented).digest()
  const b = createHash('sha256').update(configured).digest()
  return timingSafeEqual(a, b)
}

function localParts(date: Date, timezone: string): { day: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date)
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
    return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
  } catch {
    return localParts(date, 'Africa/Kampala')
  }
}

function localDayOrdinal(date: Date, timezone: string): number {
  const day = localParts(date, timezone).day
  const [year, month, dateOfMonth] = day.split('-').map(Number)
  return Math.floor(Date.UTC(year, month - 1, dateOfMonth) / 86_400_000)
}

function photoCount(raw: string): number {
  try {
    const photos: unknown = JSON.parse(raw)
    return Array.isArray(photos) ? photos.filter((photo) => typeof photo === 'string' && photo.length > 0).length : 0
  } catch {
    return 0
  }
}

function inactivityHour(userId: string, day: string): number {
  // Stable per merchant and local day: retries and multiple Worker isolates
  // cannot choose a different random hour or send duplicate reminders.
  const digest = createHash('sha256').update(userId + ':' + day).digest()
  return INACTIVITY_HOURS[digest.readUInt32BE(0) % INACTIVITY_HOURS.length]
}

type GrowthMilestone = { userId: string; eventType: string; entityId: string | null; createdAt: Date }

function latestEvent(events: GrowthMilestone[], type: string): GrowthMilestone | null {
  return events.find((event) => event.eventType === type) ?? null
}

async function persistGrowthCursor(previous: string | null, next: string): Promise<boolean> {
  if (previous !== null) {
    const result = await db.appSetting.updateMany({
      where: { key: GROWTH_CURSOR_KEY, value: previous },
      data: { value: next },
    })
    return result.count === 1
  }
  try {
    await db.appSetting.create({ data: { key: GROWTH_CURSOR_KEY, value: next } })
    return true
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return false
    throw error
  }
}

export async function POST() {
  return route(async () => {
    const hdrs = await headers()
    const configured = process.env.CRON_SECRET
    if (!secretMatches(hdrs.get('x-cron-secret'), configured)) return jsonError(403, 'Invalid cron secret')

    const now = new Date()
    // Re-activate due reminders across notification categories. The
    // quarter-hour cron also handles the shortest 15-minute snooze.
    const dueNotifications = await db.notification.findMany({
      where: {
        snoozedUntil: { lte: now },
        archivedAt: null,
        dismissedAt: null,
        completedAt: null,
      },
      orderBy: [{ snoozedUntil: 'asc' }, { id: 'asc' }],
      take: SNOOZE_BATCH_SIZE,
      select: {
        id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true,
        user: { select: { timezone: true } },
      },
    })
    // Keep a due snooze active until its merchant's local quiet window ends.
    // It will be picked up by the next quarter-hour sweep.
    const deliverableDueNotifications = dueNotifications.filter((notification) =>
      !isGrowthCoachQuietHour(localParts(now, notification.user.timezone || 'Africa/Kampala').hour),
    )
    const dueSnoozes = await db.notification.updateMany({
      where: {
        id: { in: deliverableDueNotifications.map((item) => item.id) },
        snoozedUntil: { lte: now },
        archivedAt: null,
        dismissedAt: null,
        completedAt: null,
      },
      data: { snoozedUntil: null, read: false, pushDeliveryStatus: 'NOT_ATTEMPTED', pushDeliveryAttempts: 0, pushLastAttemptAt: null, pushDeliveryLeaseUntil: null, pushDeliveredAt: null, pushLastError: null },
    })
    // A concurrent sweep can reactivate only part of this page. Deliver
    // every row that is now active and still unclaimed; the push lease makes
    // overlapping sweeps safe without dropping the successful subset.
    const reactivatedSnoozes = dueSnoozes.count > 0
      ? await db.notification.findMany({
          where: {
            id: { in: deliverableDueNotifications.map((item) => item.id) },
            snoozedUntil: null,
            read: false,
            archivedAt: null,
            dismissedAt: null,
            completedAt: null,
            pushDeliveryStatus: 'NOT_ATTEMPTED',
            pushDeliveryAttempts: 0,
          },
          orderBy: { id: 'asc' },
          select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true, category: true },
        })
      : []
    for (const notification of reactivatedSnoozes) {
      // Device push is intentionally enabled for Growth and Social alerts.
      // Other categories are reactivated in the inbox without being newly
      // promoted to device push by this shared snooze scheduler.
      if (notification.category !== 'GROWTH' && notification.category !== 'SOCIAL') continue
      await deliverPushNotification(notification.userId, notification).catch((error) =>
        console.warn('[growth-coach] snooze push delivery failed', error instanceof Error ? error.message : 'unknown error'),
      )
    }

    const retryCandidates = await db.notification.findMany({
      where: {
        category: { in: ['GROWTH', 'SOCIAL'] },
        id: { notIn: dueNotifications.map((item) => item.id) },
        read: false,
        archivedAt: null,
        dismissedAt: null,
        completedAt: null,
        snoozedUntil: null,
        OR: [
          {
            pushDeliveryStatus: { in: ['FAILED', 'PARTIAL'] },
            pushDeliveryAttempts: { lt: PUSH_DELIVERY_MAX_ATTEMPTS },
            pushLastAttemptAt: { lte: new Date(now.getTime() - PUSH_DELIVERY_RETRY_DELAY_MS) },
          },
          {
            // Recover a Worker that stopped after creating a notification
            // or claiming a push before recording the outcome. Never-attached
            // work is due immediately; claimed work respects the retry delay.
            pushDeliveryStatus: 'NOT_ATTEMPTED',
            pushDeliveryAttempts: { lt: PUSH_DELIVERY_MAX_ATTEMPTS },
            OR: [
              { pushLastAttemptAt: null },
              { pushLastAttemptAt: { lte: new Date(now.getTime() - PUSH_DELIVERY_RETRY_DELAY_MS) } },
            ],
          },
        ],
        createdAt: { gte: new Date(now.getTime() - 48 * 60 * 60_000) },
      },
      orderBy: [{ pushLastAttemptAt: 'asc' }, { id: 'asc' }],
      take: PUSH_RETRY_BATCH_SIZE,
      select: {
        id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true,
        user: { select: { timezone: true } },
      },
    })
    for (const notification of retryCandidates) {
      if (isGrowthCoachQuietHour(localParts(now, notification.user.timezone || 'Africa/Kampala').hour)) continue
      await deliverPushNotification(notification.userId, notification).catch((error) =>
        console.warn('[growth-coach] push retry failed', error instanceof Error ? error.name : 'unknown error'),
      )
    }

    // Rotate through fixed-size merchant pages rather than loading the entire
    // merchant base into one Worker invocation.
    const cursorSetting = await db.appSetting.findUnique({ where: { key: GROWTH_CURSOR_KEY }, select: { value: true } })
    const previousCursor = cursorSetting?.value ?? null
    const merchantSelect = {
      id: true,
      timezone: true,
      profile: { select: {
        photoUrl: true, description: true, area: true, hours: true,
        whatsapp: true, shopCode: true, retailStorefrontEnabled: true,
      } },
      listings: {
        where: { type: 'OFFER', ...activeListingEligibilityWhere(now) },
        select: { id: true, title: true, photos: true, publishedAt: true },
        orderBy: { publishedAt: 'desc' as const },
        take: 100,
      },
    }
    let merchants = await db.user.findMany({
      where: { isSeed: false, profile: { isNot: null }, ...(previousCursor ? { id: { gt: previousCursor } } : {}) },
      orderBy: { id: 'asc' },
      take: MERCHANT_BATCH_SIZE,
      select: merchantSelect,
    })
    // Wrap to the beginning when the cursor reaches the end of the merchant set.
    if (merchants.length === 0 && previousCursor) {
      merchants = await db.user.findMany({
        where: { isSeed: false, profile: { isNot: null } },
        orderBy: { id: 'asc' },
        take: MERCHANT_BATCH_SIZE,
        select: merchantSelect,
      })
    }
    const merchantIds = merchants.map((merchant) => merchant.id)
    const [recentGrowth, supplierCounts, activeProgrammes, milestoneEvents] = merchantIds.length
      ? await Promise.all([
          // Pull the maximum local-day boundary across common timezone offsets;
          // the merchant-specific calendar day is selected below.
          db.notification.findMany({
            where: { category: 'GROWTH', userId: { in: merchantIds }, createdAt: { gte: new Date(now.getTime() - 48 * 60 * 60_000) } },
            select: { userId: true, dedupeKey: true, createdAt: true },
          }),
          db.supplierCatalogueItem.groupBy({
            by: ['supplierId'],
            where: { supplierId: { in: merchantIds }, isActive: true },
            _count: { _all: true },
          }),
          db.wholesaleProgramme.findMany({
            where: { wholesalerId: { in: merchantIds }, status: 'ACTIVE' },
            select: { wholesalerId: true },
          }),
          db.$queryRaw<GrowthMilestone[]> `
            SELECT DISTINCT ON ("userId", "eventType")
              "userId", "eventType", "entityId", "createdAt"
            FROM "MerchantGrowthEvent"
            WHERE "userId" IN (${Prisma.join(merchantIds)})
              AND "eventType" IN ('PRODUCT_CREATED','POSTER_GENERATED','POSTER_SHARED','POSTER_SHARE_INITIATED','PRODUCT_PHOTO_ADDED','PRODUCT_PHOTOS_SHARE_INITIATED')
            ORDER BY "userId", "eventType", "createdAt" DESC, "id" DESC
          `,
        ])
      : [[], [], [], [] as GrowthMilestone[]]

    const milestonesByUser = new Map<string, GrowthMilestone[]>()
    for (const event of milestoneEvents) {
      const userEvents = milestonesByUser.get(event.userId) ?? []
      userEvents.push(event)
      milestonesByUser.set(event.userId, userEvents)
    }
    const timezoneByUser = new Map(merchants.map((merchant) => [
      merchant.id,
      merchant.timezone || 'Africa/Kampala',
    ]))
    const localDayByUser = new Map(merchants.map((merchant) => [
      merchant.id,
      localParts(now, merchant.timezone || 'Africa/Kampala').day,
    ]))
    const sentKeysByUser = new Map<string, Set<string>>()
    const countByUser = new Map<string, number>()
    for (const item of recentGrowth) {
      const timezone = timezoneByUser.get(item.userId) ?? 'Africa/Kampala'
      if (localParts(item.createdAt, timezone).day !== localDayByUser.get(item.userId)) continue
      countByUser.set(item.userId, (countByUser.get(item.userId) ?? 0) + 1)
      if (!item.dedupeKey) continue
      const keys = sentKeysByUser.get(item.userId) ?? new Set<string>()
      keys.add(item.dedupeKey)
      sentKeysByUser.set(item.userId, keys)
    }
    const supplierCountByUser = new Map(supplierCounts.map((item) => [item.supplierId, item._count._all]))
    const activeProgrammeIds = new Set(activeProgrammes.map((item) => item.wholesalerId))

    let created = 0
    let skipped = 0
    let merchantFailures = 0
    for (const merchant of merchants) {
      try {
        if (!merchant.profile) continue
        const timezone = merchant.timezone || 'Africa/Kampala'
        const local = localParts(now, timezone)
        const events = milestonesByUser.get(merchant.id) ?? []
        const posterGenerated = latestEvent(events, 'POSTER_GENERATED')
        const posterShared = latestEvent(events, 'POSTER_SHARED')
        const posterShareInitiated = latestEvent(events, 'POSTER_SHARE_INITIATED')
        const latestPhotoAdded = latestEvent(events, 'PRODUCT_PHOTO_ADDED')
        const latestPhotoShare = latestEvent(events, 'PRODUCT_PHOTOS_SHARE_INITIATED')
        const photoShareAt = latestPhotoShare && latestPhotoAdded
          && latestPhotoShare.entityId === latestPhotoAdded.entityId
          && latestPhotoShare.createdAt >= latestPhotoAdded.createdAt
          ? latestPhotoShare.createdAt : null
        const photoListing = merchant.listings.find((listing) => listing.id === latestPhotoAdded?.entityId)
        const recommendations = recommendMerchantActions({
          shopExists: true,
          shopId: merchant.id,
          profile: merchant.profile,
          retailStorefrontEnabled: merchant.profile.retailStorefrontEnabled,
          supplierCatalogueCount: supplierCountByUser.get(merchant.id) ?? 0,
          hasActiveWholesaleProgramme: activeProgrammeIds.has(merchant.id),
          activeProducts: merchant.listings.map((listing) => ({
            id: listing.id,
            title: listing.title,
            photoCount: photoCount(listing.photos),
          })),
          posterGeneratedAt: posterGenerated?.createdAt ?? null,
          posterSharedAt: posterShared?.createdAt ?? null,
          posterShareInitiatedAt: posterShareInitiated?.createdAt ?? null,
          latestPhotoAddedAt: latestPhotoAdded?.createdAt ?? null,
          latestPhotoListingId: latestPhotoAdded?.entityId ?? null,
          latestPhotoListingTitle: photoListing && photoCount(photoListing.photos) > 0 ? photoListing.title : null,
          productPhotosShareInitiatedAt: photoShareAt,
        })

      const growthCount = countByUser.get(merchant.id) ?? 0
      if (growthCount >= GROWTH_COACH_DAILY_CAP) {
        skipped += 1
        continue
      }

      if (SCHEDULED_HOURS.has(local.hour) && recommendations.length > 0) {
        const sentKeys = sentKeysByUser.get(merchant.id) ?? new Set<string>()
        const next = recommendations.find((item) => canCreateGrowthCoachNotification(growthCount, sentKeys, `growth:${local.day}:${item.key}`))
        if (next) {
          const dedupeKey = `growth:${local.day}:${next.key}`
          const result = await db.notification.createMany({
            data: [{
              userId: merchant.id,
              type: next.type,
              category: 'GROWTH',
              priority: next.priority,
              title: next.title,
              body: next.body,
              actionUrl: next.actionUrl,
              actionLabel: next.actionLabel,
              source: `SCHEDULED_${local.hour}:${next.reason}`,
              dedupeKey,
            }],
            skipDuplicates: true,
          })
          created += result.count
          if (result.count > 0) {
            const notification = await db.notification.findUnique({
              where: { userId_dedupeKey: { userId: merchant.id, dedupeKey } },
              select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true },
            })
            if (notification) await deliverPushNotification(merchant.id, notification)
            sentKeys.add(dedupeKey)
            sentKeysByUser.set(merchant.id, sentKeys)
            countByUser.set(merchant.id, growthCount + 1)
          }
        }
      }

      // Re-engage around meaningful product-post gaps, not merely days the
      // merchant did not open the dashboard. A shop can be active in Mudaala
      // and still need a prompt to publish something fresh.
        const latestProductPost = [
          latestEvent(events, 'PRODUCT_CREATED')?.createdAt ?? null,
          merchant.listings[0]?.publishedAt ?? null,
        ].filter((date): date is Date => date !== null)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null
        const postAgeDays = latestProductPost
          ? Math.max(0, localDayOrdinal(now, timezone) - localDayOrdinal(latestProductPost, timezone))
          : 0
        const inactivityStage = productPostGapStage(postAgeDays)

        if (!isGrowthCoachQuietHour(local.hour) && inactivityStage !== null && local.hour === inactivityHour(merchant.id, local.day)) {
          const postAnchor = latestProductPost!.toISOString()
          const dedupeKey = `growth:post-gap:${postAnchor}:${inactivityStage}d`
          const sentKeys = sentKeysByUser.get(merchant.id) ?? new Set<string>()
          if (canCreateGrowthCoachNotification(countByUser.get(merchant.id) ?? 0, sentKeys, dedupeKey)) {
            const reminder = inactivityStage === 3
            ? {
                title: 'It has been a few days since your last post',
                body: 'Your last product post was 3 days ago. Add a fresh item or update its photos so nearby customers have something new to discover.',
              }
            : inactivityStage === 5
              ? {
                  title: 'Give your shop something new to show',
                  body: 'It has been 5 days since your last product post. Share a product customers can ask you about today.',
                }
              : {
                  title: 'Let’s bring your shop back into view',
                  body: 'It has been a week since your last product post. Add a new product or refresh your catalogue to give customers a reason to visit.',
                }
          const result = await db.notification.createMany({
            data: [{
              userId: merchant.id,
              type: `GROWTH_POST_GAP_${inactivityStage}D`,
              category: 'GROWTH',
              priority: inactivityStage === 7 ? 'HIGH' : 'NORMAL',
              title: reminder.title,
              body: reminder.body,
              actionUrl: '/#/publish',
              actionLabel: 'Post a product',
              source: `PRODUCT_POST_GAP_${inactivityStage}D`,
              dedupeKey,
            }],
            skipDuplicates: true,
          })
          created += result.count
          if (result.count > 0) {
            const notification = await db.notification.findUnique({
              where: { userId_dedupeKey: { userId: merchant.id, dedupeKey } },
              select: { id: true, userId: true, title: true, body: true, actionUrl: true, actionLabel: true, priority: true },
            })
            if (notification) await deliverPushNotification(merchant.id, notification)
            sentKeys.add(dedupeKey)
            sentKeysByUser.set(merchant.id, sentKeys)
            countByUser.set(merchant.id, (countByUser.get(merchant.id) ?? 0) + 1)
          }
        }
        }
      } catch (error) {
        merchantFailures++
        console.warn('[growth-coach] merchant processing failed', error instanceof Error ? error.name : 'unknown error')
      }
    }

    const nextCursor = merchants.length === MERCHANT_BATCH_SIZE ? merchants[merchants.length - 1]!.id : ''
    const cursorAdvanced = await persistGrowthCursor(previousCursor, nextCursor)

    return jsonOk({
      merchantsChecked: merchants.length,
      notificationsCreated: created,
      snoozesReactivated: dueSnoozes.count,
      merchantsAtDailyCap: skipped,
      merchantFailures,
      pushRetriesConsidered: retryCandidates.length,
      cursorAdvanced,
    })
  })
}
