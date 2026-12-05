import { jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { isAdminIdentity } from '@/lib/admin'
import { canUseMediaFeatures, hasActiveMediaEntitlement, isMediaTestAdmin } from '@/lib/merchant-media'

export async function GET() {
  return route(async () => {
    const user = await requireSeller('Sign in to view your shop media')
    const allowed = canUseMediaFeatures(user.id, isAdminIdentity(user))
    const testAdmin = isMediaTestAdmin(user.id, isAdminIdentity(user))
    if (!allowed) return jsonOk({ media: [], publishingEnabled: false, eligible: false, canPublish: false, reason: 'Shop media publishing is not available for this account.' })
    const [profile, entitlement, media] = await Promise.all([
      db.businessProfile.findUnique({
        where: { userId: user.id },
        select: { verified: true, moderationStatus: true },
      }),
      db.merchantMediaEntitlement.findUnique({
        where: { userId: user.id },
        select: { status: true, startsAt: true, endsAt: true },
      }),
      db.merchantMedia.findMany({
        where: { ownerId: user.id, scope: 'SHOP', status: { not: 'DELETED' } },
        select: {
          id: true,
          kind: true,
          canonicalUrl: true,
          status: true,
          moderationStatus: true,
          visibility: true,
          caption: true,
          durationSeconds: true,
          width: true,
          height: true,
          createdAt: true,
          publishedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ])
    const publishingEnabled = allowed
    const eligible = testAdmin || Boolean(
      profile &&
      profile.moderationStatus === 'ACTIVE' &&
      hasActiveMediaEntitlement({ verified: profile.verified, entitlement }),
    )
    return jsonOk({
      media,
      publishingEnabled,
      eligible,
      canPublish: publishingEnabled && (testAdmin || eligible),
      reason: !publishingEnabled
        ? 'Shop media publishing is not available for this account.'
        : !profile || profile.moderationStatus !== 'ACTIVE'
          ? 'Set up an active shop profile to publish shop media.'
          : !profile.verified
            ? 'Shop media publishing is reserved for verified shops.'
            : !eligible
              ? 'An active premium media entitlement is required.'
              : null,
    })
  })
}
