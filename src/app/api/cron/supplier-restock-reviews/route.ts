import { createHash, timingSafeEqual } from 'node:crypto'
import { headers } from 'next/headers'
import { route, jsonOk, jsonError } from '@/lib/api'
import { processNextSupplierRestockReviewTask } from '@/lib/workflows/supplier-restock-review'

const MAX_TASKS_PER_RUN = 10
const WORKER_REF = 'mudaala-supplier-restock-scheduler'

function secretMatches(presented: string | null, configured: string | undefined): boolean {
  if (!configured || !presented) return false
  const expected = createHash('sha256').update(configured).digest()
  const actual = createHash('sha256').update(presented).digest()
  return timingSafeEqual(actual, expected)
}

/**
 * Internal scheduled entrypoint only. The existing Worker cron supplies
 * x-cron-secret; callers cannot choose task types, owners or worker identity.
 */
export async function POST() {
  return route(async () => {
    const hdrs = await headers()
    const configured = process.env.CRON_SECRET
    if (!configured) return jsonError(503, 'Supplier restock worker is not configured.')
    if (!secretMatches(hdrs.get('x-cron-secret'), configured)) {
      return jsonError(403, 'Invalid cron secret')
    }

    const outcomes = {
      processed: 0,
      succeeded: 0,
      failed: 0,
      retryScheduled: 0,
      leaseLost: 0,
    }

    for (let index = 0; index < MAX_TASKS_PER_RUN; index += 1) {
      const result = await processNextSupplierRestockReviewTask(WORKER_REF)
      if (!result) break
      outcomes.processed += 1
      if (result.status === 'succeeded') outcomes.succeeded += 1
      else if (result.status === 'failed') outcomes.failed += 1
      else if (result.status === 'retry_scheduled') outcomes.retryScheduled += 1
      else outcomes.leaseLost += 1
    }

    return jsonOk(outcomes)
  })
}
