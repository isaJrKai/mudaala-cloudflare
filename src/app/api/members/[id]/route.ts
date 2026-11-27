import { ApiError, jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

// Public member identity is intentionally minimal. Private contact details,
// credentials, account settings and conversation data never leave this route.
export async function GET(_request: Request, { params }: Params) {
  return route(async () => {
    const { id } = await params
    const member = await db.user.findFirst({
      where: { id, suspendedAt: null, isSeed: false },
      select: {
        id: true,
        name: true,
        createdAt: true,
        profile: {
          select: {
            businessName: true,
            photoUrl: true,
            moderationStatus: true,
            retailStorefrontEnabled: true,
          },
        },
      },
    })
    if (!member) throw new ApiError(404, 'This member profile is unavailable.')

    const publicShop = member.profile
      && member.profile.moderationStatus === 'ACTIVE'
      && member.profile.retailStorefrontEnabled
      && member.profile.businessName?.trim()
      ? {
          name: member.profile.businessName.trim(),
          photoUrl: member.profile.photoUrl,
          href: `#/shop/${encodeURIComponent(member.id)}`,
        }
      : null

    return jsonOk({
      member: {
        id: member.id,
        name: member.name,
        photoUrl: publicShop?.photoUrl ?? null,
        memberSince: member.createdAt.toISOString(),
        shop: publicShop,
      },
    })
  })
}
