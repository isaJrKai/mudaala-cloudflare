import { ApiError } from '@/lib/api'
import type { Prisma } from '@prisma/client'
import { trackedStockAvailabilityStatus } from './catalogue-inventory'

/**
 * Synchronise only availability for an explicitly linked, tracked,
 * variantless BusinessProduct. The exact stock balance remains private.
 *
 * Call inside the transaction that changed stock or the product link. Because
 * stock writers lock the BusinessProduct row before reaching this helper,
 * concurrent stock changes serialize and the listing receives the final
 * committed status.
 */
export async function syncLinkedBusinessProductAvailability(
  tx: Prisma.TransactionClient,
  merchantId: string,
  productId: string,
  now = new Date(),
): Promise<void> {
  const product = await tx.businessProduct.findFirst({
    where: { id: productId, userId: merchantId },
    select: {
      id: true,
      listingId: true,
      unit: true,
      currency: true,
      stockOnHand: true,
      trackInventory: true,
      archived: true,
      listing: {
        select: {
          id: true,
          userId: true,
          type: true,
          unit: true,
          currency: true,
        },
      },
    },
  })

  if (!product?.listingId || !product.trackInventory || product.archived) return

  const linked = product.listing
  if (
    !linked ||
    linked.id !== product.listingId ||
    linked.userId !== merchantId ||
    linked.type !== 'OFFER' ||
    (linked.unit ?? '').trim().toLowerCase() !== product.unit.trim().toLowerCase() ||
    linked.currency !== product.currency
  ) {
    throw new ApiError(409, 'The linked public listing is no longer compatible with tracked stock. Review the listing link before changing stock.')
  }

  const variantCount = await tx.listingVariant.count({
    where: { listingId: product.listingId },
  })
  if (variantCount > 0) {
    throw new ApiError(409, 'This listing has separate variant stock. Unlink the generic stock item and manage each variant individually.')
  }

  const availabilityStatus = trackedStockAvailabilityStatus(product.stockOnHand.toString())
  if (availabilityStatus === 'UNKNOWN') {
    throw new ApiError(409, 'The linked stock balance is invalid. Reconcile stock before publishing availability.')
  }

  const changed = await tx.listing.updateMany({
    where: {
      id: product.listingId,
      userId: merchantId,
      type: 'OFFER',
      unit: product.unit,
      currency: product.currency,
    },
    data: {
      availabilityStatus,
      availabilityUpdatedAt: now,
    },
  })
  if (changed.count !== 1) {
    throw new ApiError(409, 'The linked public listing changed during the stock update. Review the listing link and retry.')
  }
}

/**
 * Remove the old inventory-derived assertion when a seller unlinks, archives,
 * or disables tracking for the stock record that supplied it.
 */
export async function clearLinkedBusinessProductAvailability(
  tx: Prisma.TransactionClient,
  merchantId: string,
  listingId: string,
): Promise<void> {
  await tx.listing.updateMany({
    where: { id: listingId, userId: merchantId, type: 'OFFER' },
    data: {
      availabilityStatus: 'UNKNOWN',
      availabilityUpdatedAt: null,
    },
  })
}
