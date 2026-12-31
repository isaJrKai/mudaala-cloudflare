import { db } from '@/lib/db'

export type ListingEngagementEvent = 'VIEW' | 'CALL_CLICK' | 'WHATSAPP_CLICK' | 'SHARE_CLICK'

export function ugandaCalendarDay(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const part = (type: 'year' | 'month' | 'day') => parts.find((value) => value.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

/**
 * Increment a daily aggregate without retaining a viewer identity, IP address,
 * phone number, or raw event stream. Click counts represent actions, not unique
 * people or completed transactions.
 */
export async function recordListingDailyEvent(input: {
  listingId: string
  ownerId: string
  listingTitle: string
  event: ListingEngagementEvent
  occurredAt?: Date
}) {
  const day = ugandaCalendarDay(input.occurredAt)
  const base = {
    listingId: input.listingId,
    ownerId: input.ownerId,
    listingTitle: input.listingTitle,
    day,
    views: input.event === 'VIEW' ? 1 : 0,
    callClicks: input.event === 'CALL_CLICK' ? 1 : 0,
    whatsappClicks: input.event === 'WHATSAPP_CLICK' ? 1 : 0,
    shareClicks: input.event === 'SHARE_CLICK' ? 1 : 0,
  }
  const update = input.event === 'VIEW'
    ? { views: { increment: 1 } }
    : input.event === 'CALL_CLICK'
      ? { callClicks: { increment: 1 } }
      : input.event === 'WHATSAPP_CLICK'
        ? { whatsappClicks: { increment: 1 } }
        : { shareClicks: { increment: 1 } }

  return db.listingDailyAnalytics.upsert({
    where: { listingId_day: { listingId: input.listingId, day } },
    create: base,
    update,
  })
}

export type ListingExposureSurface = 'browse' | 'home' | 'hero' | 'spotlight-control' | 'spotlight-explore' | 'related' | 'shop' | 'daily-drop' | 'recommendations'
export type ListingExposureKind = 'IMPRESSION' | 'OPEN'

/** Store only a Kampala-day aggregate by listing, surface and coarse position. */
export async function recordListingExposure(input: {
  listingId: string
  surface: ListingExposureSurface
  posBucket: number
  kind: ListingExposureKind
  occurredAt?: Date
}) {
  const day = ugandaCalendarDay(input.occurredAt)
  const identity = {
    listingId: input.listingId,
    day,
    surface: input.surface,
    posBucket: input.posBucket,
  }
  return db.listingExposureDaily.upsert({
    where: { listingId_day_surface_posBucket: identity },
    create: {
      ...identity,
      impressions: input.kind === 'IMPRESSION' ? 1 : 0,
      opens: input.kind === 'OPEN' ? 1 : 0,
    },
    update: input.kind === 'IMPRESSION'
      ? { impressions: { increment: 1 } }
      : { opens: { increment: 1 } },
  })
}

export type ShopEngagementEvent = 'SHOP_VIEW' | 'CALL_CLICK' | 'WHATSAPP_CLICK' | 'SHARE_CLICK'

export async function recordShopDailyEvent(input: {
  ownerId: string
  event: ShopEngagementEvent
  occurredAt?: Date
}) {
  const day = ugandaCalendarDay(input.occurredAt)
  const base = {
    ownerId: input.ownerId,
    day,
    views: input.event === 'SHOP_VIEW' ? 1 : 0,
    callClicks: input.event === 'CALL_CLICK' ? 1 : 0,
    whatsappClicks: input.event === 'WHATSAPP_CLICK' ? 1 : 0,
    shareClicks: input.event === 'SHARE_CLICK' ? 1 : 0,
  }
  const update = input.event === 'SHOP_VIEW'
    ? { views: { increment: 1 } }
    : input.event === 'CALL_CLICK'
      ? { callClicks: { increment: 1 } }
      : input.event === 'WHATSAPP_CLICK'
        ? { whatsappClicks: { increment: 1 } }
        : { shareClicks: { increment: 1 } }

  return db.shopDailyAnalytics.upsert({
    where: { ownerId_day: { ownerId: input.ownerId, day } },
    create: base,
    update,
  })
}

/** Move by whole Kampala calendar days rather than fixed 24-hour windows. */
export function ugandaCalendarDayOffset(daysAgo: number, date: Date = new Date()): string {
  if (!Number.isInteger(daysAgo) || daysAgo < 0 || daysAgo > 3660) {
    throw new RangeError('daysAgo must be an integer between 0 and 3660')
  }
  const [year, month, day] = ugandaCalendarDay(date).split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, day! - daysAgo)).toISOString().slice(0, 10)
}

export function ugandaCalendarStart(daysAgo: number = 0, date: Date = new Date()): Date {
  return new Date(ugandaCalendarDayOffset(daysAgo, date) + 'T00:00:00+03:00')
}
