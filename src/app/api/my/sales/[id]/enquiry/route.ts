import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { auditActorRef } from '@/lib/audit'

type Context = { params: Promise<{ id: string }> }

const linkSchema = z.object({
  enquiryId: z.string().trim().min(1).max(128),
})

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const { enquiryId } = await parseBody(request, linkSchema)

    const result = await db.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id, userId: user.id },
        include: {
          items: {
            include: {
              product: {
                select: {
                  name: true,
                  listingId: true,
                  listing: { select: { title: true } },
                },
              },
            },
          },
        },
      })
      if (!sale) throw new ApiError(404, 'Sale not found')
      if (sale.status !== 'COMPLETED') throw new ApiError(409, 'Only a completed sale can be linked to an enquiry')

      // Authorize the requested enquiry before inspecting the sale's current
      // attribution. This keeps cross-merchant attempts consistently denied
      // without revealing whether a sale has already been linked.
      const enquiry = await tx.enquiry.findUnique({
        where: { id: enquiryId },
        select: {
          id: true,
          merchantId: true,
          listingId: true,
          listing: { select: { title: true } },
        },
      })
      if (!enquiry || enquiry.merchantId !== user.id) {
        throw new ApiError(403, 'You cannot attribute a sale to that enquiry.')
      }

      if (sale.enquiryId) {
        if (sale.enquiryId === enquiryId && sale.attribution === 'MUDAALA_ENQUIRY') {
          return { id: sale.id, enquiryId: sale.enquiryId, attribution: sale.attribution, replayed: true }
        }
        throw new ApiError(409, 'This sale is already linked to an enquiry')
      }

      for (const item of sale.items) {
        const product = item.product
        if (product.listingId && product.listingId !== enquiry.listingId) {
          const productListing = product.listing?.title || product.listingId
          throw new ApiError(
            422,
            'Product "' + product.name + '" is linked to listing "' + productListing
              + '", but this enquiry is for listing "' + enquiry.listing.title + '".',
          )
        }
      }

      // The conditional update is the concurrency boundary: two attempts to
      // attach different enquiries cannot both win for the same sale.
      const changed = await tx.sale.updateMany({
        where: { id: sale.id, userId: user.id, status: 'COMPLETED', enquiryId: null },
        data: { enquiryId: enquiry.id, attribution: 'MUDAALA_ENQUIRY' },
      })
      if (changed.count !== 1) throw new ApiError(409, 'This sale was changed while you were linking its enquiry. Refresh and try again.')

      const { ensureSaleAffiliateConversion } = await import('@/lib/sale-affiliates')
      await ensureSaleAffiliateConversion(tx, sale.id, user.id, enquiry.id)

      await tx.auditLog.create({
        data: {
          actorRef: await auditActorRef(tx, user.id),
          action: 'SALE_ATTRIBUTION_LINKED',
          targetType: 'Sale',
          targetId: sale.id,
          reason: 'Seller linked a completed sale to a Mudaala enquiry',
          metadata: { enquiryId: enquiry.id },
        },
      })

      return { id: sale.id, enquiryId: enquiry.id, attribution: 'MUDAALA_ENQUIRY', replayed: false }
    })

    return jsonOk({ sale: result })
  })
}
