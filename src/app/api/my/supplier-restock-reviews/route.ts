import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { hit } from '@/lib/rate-limit'
import { listOwnerTasks } from '@/lib/task-lifecycle'
import {
  createSupplierRestockReviewTask,
  supplierRestockReviewRequestSchema,
} from '@/lib/workflows/supplier-restock-review'

export async function GET() {
  return route(async () => {
    const seller = await requireSeller()
    const tasks = await listOwnerTasks(seller.id, 'supplier_restock_review', 10)
    return jsonOk({ tasks })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const seller = await requireSeller()
    const limit = await hit('supplier-restock-review:create:' + seller.id, 20, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'Too many restock reviews. Try again later.')
    const data = await parseBody(request, supplierRestockReviewRequestSchema)
    const submission = await createSupplierRestockReviewTask(
      seller.id,
      data.idempotencyKey,
      { matches: data.matches },
    )
    return jsonOk({
      task: submission.task,
      replayed: !submission.created,
    }, submission.created ? 202 : 200)
  })
}
