import { NextRequest } from 'next/server'
import { route, jsonOk, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/client-ip'
import { publicShopOwnerWhere } from '@/lib/shop-visibility'

// Lightweight public discovery payload for the Browse feed. The client sends
// only shop IDs already present in the public listings response; this route
// returns no phone numbers, account details, or private merchant data.
export async function GET(request: NextRequest) {
  return route(async () => {
    const rawIds = (request.nextUrl.searchParams.get('ids') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
    const ids = [...new Set(rawIds)]
    const directory = request.nextUrl.searchParams.get('directory') === '1'

    if (!directory && ids.length === 0) return jsonOk({ shops: [] })
    if (ids.length > 8 || ids.some((id) => id.length > 64)) {
      throw new ApiError(400, 'Invalid shop discovery request')
    }

    const verdict = await hit(`shop-discovery:ip:${getClientIp(request)}`, 60, 60_000)
    if (!verdict.ok) {
      throw new ApiError(429, 'Shop discovery is temporarily busy. Please try again shortly')
    }

    if (directory) {
      const directoryWhere = {
        ...publicShopOwnerWhere,
        isSeed: false,
        profile: { is: { isSeed: false, moderationStatus: 'ACTIVE' as const } },
        OR: [
          { listings: { some: { status: 'ACTIVE' as const, isSeed: false } } },
          { showroomItems: { some: {} } },
        ],
      }
      const directoryCount = await db.user.count({ where: directoryWhere })
      const directoryWindowSize = 120
      const kampalaDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Kampala',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date())
      const dayNumber = Math.floor(Date.parse(`${kampalaDay}T00:00:00Z`) / 86_400_000)
      const directoryWindows = Math.max(1, Math.ceil(directoryCount / directoryWindowSize))
      const directoryOffset = (dayNumber % directoryWindows) * directoryWindowSize
      const directoryRows = await db.user.findMany({
        where: directoryWhere,
        orderBy: { createdAt: 'desc' },
        skip: directoryOffset,
        // A bounded daily window lets older shops rotate into discovery without
        // loading the entire directory on every buyer visit.
        take: directoryWindowSize,
        select: {
          id: true,
          name: true,
          profile: {
            select: {
              businessName: true,
              photoUrl: true,
              coverPhotoUrl: true,
              category: true,
              area: true,
              county: true,
            },
          },
          showroomItems: {
            orderBy: { createdAt: 'desc' },
            take: 2,
            select: {
              id: true,
              title: true,
              description: true,
              category: true,
              price: true,
              currency: true,
              availability: true,
              photoUrl: true,
              createdAt: true,
            },
          },
        },
      })
      const publishedShowrooms = await db.shopShowroom.findMany({
        where: { status: 'PUBLISHED', publishedAt: { lte: new Date() }, user: { is: { ...publicShopOwnerWhere, isSeed: false, profile: { is: { isSeed: false, moderationStatus: 'ACTIVE' } } } } },
        orderBy: { publishedAt: 'desc' },
        take: 16,
        select: {
          slug: true, title: true, headline: true, coverPhotoUrl: true,
          user: {
            select: {
              id: true, name: true,
              profile: { select: { businessName: true, category: true, area: true, county: true } },
            },
          },
        },
      })
      return jsonOk({
        showrooms: publishedShowrooms.map((showroom) => ({
          slug: showroom.slug,
          title: showroom.title,
          headline: showroom.headline,
          coverPhotoUrl: showroom.coverPhotoUrl,
          shop: {
            id: showroom.user.id,
            name: showroom.user.profile?.businessName?.trim() || showroom.user.name,
            category: showroom.user.profile?.category ?? null,
            area: showroom.user.profile?.area ?? null,
            county: showroom.user.profile?.county ?? null,
          },
        })),
        shops: directoryRows.map((row) => ({
          id: row.id,
          name: row.profile?.businessName?.trim() || row.name,
          photoUrl: row.profile?.photoUrl ?? row.profile?.coverPhotoUrl ?? null,
          category: row.profile?.category ?? null,
          area: row.profile?.area ?? null,
          county: row.profile?.county ?? null,
          showroomItems: row.showroomItems.map((item) => ({
            ...item,
            createdAt: item.createdAt.toISOString(),
          })),
        })),
      })
    }

    const rows = await db.user.findMany({
      where: { id: { in: ids }, ...publicShopOwnerWhere },
      select: {
        id: true,
        name: true,
        profile: {
          select: {
            businessName: true,
            photoUrl: true,
            coverPhotoUrl: true,
            category: true,
            area: true,
            county: true,
          },
        },
        showroomItems: {
          orderBy: { createdAt: 'desc' },
          take: 2,
          select: {
            id: true,
            title: true,
            description: true,
            category: true,
            price: true,
            currency: true,
            availability: true,
            photoUrl: true,
            createdAt: true,
          },
        },
      },
    })

    const byId = new Map(rows.map((row) => [row.id, row]))
    const shops = ids.flatMap((id) => {
      const row = byId.get(id)
      if (!row) return []
      return [{
        id: row.id,
        name: row.profile?.businessName?.trim() || row.name,
        photoUrl: row.profile?.photoUrl ?? null,
        category: row.profile?.category ?? null,
        area: row.profile?.area ?? null,
        county: row.profile?.county ?? null,
        showroomItems: row.showroomItems.map((item) => ({
          ...item,
          createdAt: item.createdAt.toISOString(),
        })),
      }]
    })

    return jsonOk({ shops })
  })
}
