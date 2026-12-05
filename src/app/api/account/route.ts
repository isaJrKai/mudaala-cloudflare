// DELETE /api/account - the door out, and it must cost the user something to
// walk through: the password, typed again. A stolen open tab alone cannot
// erase someone's shop.
//
// What goes:
//   - the user row, and with it (database cascade) every session, listing,
//     saved search, notification, the business profile and any password-reset
//     rows
//   - every photo those rows pointed at, deleted from storage (local disk or
//     the S3 bucket) AFTER the rows are gone - a failed file delete is logged,
//     never allowed to half-cancel an account deletion
//   - seed-fixture photos (/uploads/seed/) are shared development fixtures
//     and are never touched
//
// What stays, cut loose from the identity:
//   - reports the user filed: reporterId becomes null, the moderation record
//     keeps doing its job for the community it was written for
//   - audit-log rows the user acted in: actorId becomes null - the action
//     happened; the actor no longer exists

import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { accountDeleteSchema } from '@/lib/validation'
import { verifyPassword, clearSessionCookie } from '@/lib/auth'
import { chooseStorage } from '@/lib/storage'
import { photosOf } from '@/lib/ad-page'
import { db } from '@/lib/db'

export async function DELETE(request: Request) {
  return route(async () => {
    const user = await requireUser('Sign in to delete your account')
    const data = await parseBody(request, accountDeleteSchema)

    if (!await verifyPassword(data.password, user.passwordHash)) {
      // 403 on purpose: the session is valid, the action is denied. A 401
      // here would read as a dead session to the client's self-heal and
      // silently clear the token of someone who merely mistyped.
      throw new ApiError(403, 'That password does not match. Nothing was deleted.')
    }

    // Serialize deletion against new FK-backed business writes. Locking the
    // User row before the preflight means concurrent sales, stock movements,
    // enquiries and commercial records cannot slip in between the counts and
    // the cascade. The guard and deletion commit or roll back together.
    const photoUrls = await db.$transaction(async (tx) => {
      await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`

      const [
        saleCount,
        stockMovementCount,
        affiliateConversionCount,
        affiliateOfferCount,
        affiliatePartnershipCount,
        wholesaleProgrammeCount,
        retailerApplicationCount,
        wholesalePartnershipCount,
        merchantEnquiryCount,
        appealCaseCount,
        policyViolationCount,
        businessProductCount,
        supplierCatalogueItemCount,
        adCampaignCount,
        merchantMediaCount,
        mediaUploadIntentCount,
      ] = await Promise.all([
        tx.sale.count({ where: { userId: user.id } }),
        tx.stockMovement.count({ where: { userId: user.id } }),
        tx.affiliateConversion.count({
          where: { OR: [{ merchantId: user.id }, { mvpId: user.id }] },
        }),
        tx.affiliateOffer.count({ where: { merchantId: user.id } }),
        tx.affiliatePartnership.count({ where: { mvpId: user.id } }),
        tx.wholesaleProgramme.count({ where: { wholesalerId: user.id } }),
        tx.retailerApplication.count({ where: { retailerId: user.id } }),
        tx.wholesalePartnership.count({ where: { retailerId: user.id } }),
        tx.enquiry.count({ where: { merchantId: user.id } }),
        tx.appealCase.count({ where: { ownerId: user.id } }),
        tx.policyViolation.count({ where: { userId: user.id } }),
        tx.businessProduct.count({ where: { userId: user.id } }),
        tx.supplierCatalogueItem.count({ where: { supplierId: user.id } }),
        tx.adCampaign.count({ where: { advertiserId: user.id } }),
        tx.merchantMedia.count({ where: { ownerId: user.id } }),
        tx.mediaUploadIntent.count({ where: { ownerId: user.id } }),
      ])

      if (
        saleCount > 0 || stockMovementCount > 0 || affiliateConversionCount > 0 ||
        affiliateOfferCount > 0 || affiliatePartnershipCount > 0 ||
        wholesaleProgrammeCount > 0 || retailerApplicationCount > 0 ||
        wholesalePartnershipCount > 0 || merchantEnquiryCount > 0 ||
        appealCaseCount > 0 || policyViolationCount > 0 || businessProductCount > 0 ||
        supplierCatalogueItemCount > 0 || adCampaignCount > 0 ||
        merchantMediaCount > 0 || mediaUploadIntentCount > 0
      ) {
        throw new ApiError(
          409,
          'This account has recorded business or trust history that must be preserved. No data was deleted. Please contact support to request a safe anonymization review.',
        )
      }

      // Collect owned media while the account row is locked, before its
      // dependent catalogue rows are removed by the same transaction.
      const [listings, profile, collections, showrooms] = await Promise.all([
        tx.listing.findMany({ where: { userId: user.id }, select: { photos: true } }),
        tx.businessProfile.findUnique({ where: { userId: user.id }, select: { photoUrl: true, coverPhotoUrl: true } }),
        tx.productCollection.findMany({ where: { userId: user.id }, select: { coverPhotoUrl: true } }),
        tx.shopShowroom.findMany({
          where: { userId: user.id },
          select: { logoUrl: true, coverPhotoUrl: true, photos: true },
        }),
      ])
      const ownedPhotoUrls = new Set<string>()
      for (const listing of listings) {
        for (const url of photosOf(listing.photos)) {
          if (!url.includes('/uploads/seed/')) ownedPhotoUrls.add(url)
        }
      }
      if (profile?.photoUrl && !profile.photoUrl.includes('/uploads/seed/')) {
        ownedPhotoUrls.add(profile.photoUrl)
      }
      if (profile?.coverPhotoUrl && !profile.coverPhotoUrl.includes('/uploads/seed/')) {
        ownedPhotoUrls.add(profile.coverPhotoUrl)
      }
      for (const collection of collections) {
        if (collection.coverPhotoUrl && !collection.coverPhotoUrl.includes('/uploads/seed/')) {
          ownedPhotoUrls.add(collection.coverPhotoUrl)
        }
      }
      for (const showroom of showrooms) {
        for (const url of photosOf(showroom.photos)) {
          if (!url.includes('/uploads/seed/')) ownedPhotoUrls.add(url)
        }
        for (const url of [showroom.logoUrl, showroom.coverPhotoUrl]) {
          if (url && !url.includes('/uploads/seed/')) ownedPhotoUrls.add(url)
        }
      }

      // These records outlive the account by design; detach identity before
      // the cascade. Both updates and the deletion are atomic.
      await tx.report.updateMany({ where: { reporterId: user.id }, data: { reporterId: null } })
      await tx.auditLog.updateMany({ where: { actorId: user.id }, data: { actorId: null } })
      await tx.user.delete({ where: { id: user.id } })
      return [...ownedPhotoUrls]
    })

    await clearSessionCookie()

    // Storage cleanup last, best-effort per file: the account is already gone,
    // so one stubborn object is a cleanup log line, not a failed request.
    const storage = chooseStorage()
    const results = await Promise.allSettled([...photoUrls].map((url) => storage.remove(url)))
    for (const result of results) {
      if (result.status === 'rejected') {
        console.error('[account] photo cleanup failed:', result.reason instanceof Error ? result.reason.message : result.reason)
      }
    }

    return jsonOk({ deleted: true })
  })
}
