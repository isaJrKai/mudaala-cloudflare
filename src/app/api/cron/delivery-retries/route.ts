import { headers } from 'next/headers'
import { route, jsonOk, jsonError } from '@/lib/api'
import { retryPendingEnquiryMessages } from '@/lib/enquiry-delivery'
import { ENQUIRY_DELIVERY_BATCH_SIZE } from '@/lib/enquiry-delivery-policy'
import { matchesCronSecret } from '@/lib/cron-auth'


/** Bounded delivery-only task, called every 15 minutes by the Worker. */
export async function POST() {
  return route(async () => {
    const hdrs = await headers()
    const configured = process.env.CRON_SECRET
    if (!configured) return jsonError(503, 'Delivery retry endpoint is not configured.')
    if (!matchesCronSecret(hdrs.get('x-cron-secret'), configured)) return jsonError(403, 'Invalid cron secret')
    const enquiryDeliveries = await retryPendingEnquiryMessages(ENQUIRY_DELIVERY_BATCH_SIZE)
    return jsonOk({ enquiryDeliveries })
  })
}
