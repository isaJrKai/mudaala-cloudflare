import { route, jsonOk, requireSeller, ApiError } from '@/lib/api'
import {
  getTask,
  getTaskEvents,
  requestTaskCancellation,
} from '@/lib/task-lifecycle'

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: Context) {
  return route(async () => {
    const seller = await requireSeller()
    const { id } = await context.params
    const task = await getTask(seller.id, id)
    if (!task || task.taskType !== 'supplier_restock_review') {
      throw new ApiError(404, 'This restock review was not found.')
    }
    const events = await getTaskEvents(seller.id, id)
    return jsonOk({ task, events })
  })
}

export async function DELETE(_request: Request, context: Context) {
  return route(async () => {
    const seller = await requireSeller()
    const { id } = await context.params
    const task = await getTask(seller.id, id)
    if (!task || task.taskType !== 'supplier_restock_review') {
      throw new ApiError(404, 'This restock review was not found.')
    }
    const cancelled = await requestTaskCancellation(seller.id, id)
    if (!cancelled) throw new ApiError(404, 'This restock review was not found.')
    return jsonOk({ task: cancelled })
  })
}
