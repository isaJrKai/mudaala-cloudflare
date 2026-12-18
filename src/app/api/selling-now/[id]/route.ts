import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'

type Params = { params: Promise<{ id: string }> }

const statusSchema = z.object({
  status: z.enum(['PAUSED', 'SOLD', 'WITHDRAWN']),
})

export async function PATCH(request: Request, { params }: Params) {
  return route(async () => {
    const seller = await requireSeller()
    const { id } = await params
    const body = await parseBody(request, statusSchema)
    const now = new Date()
    const result = await db.sellingNowOffer.updateMany({
      where: {
        id,
        sellerId: seller.id,
        status: { in: ['LIVE', 'PAUSED'] },
        expiresAt: { gt: now },
      },
      data: { status: body.status, activeUntil: now },
    })
    if (!result.count) throw new ApiError(409, 'This offer is no longer available to update.')
    return jsonOk({ ok: true, status: body.status })
  })
}
