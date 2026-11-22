import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit as hitMerchantAnalysisLimit } from '@/lib/rate-limit'
import {
  createMerchantAnalyticsCapability,
  createMerchantTaskAccessCapability,
  verifyMerchantTaskAccessCapability,
} from '@/lib/hermes-merchant-capability'
import { hermesClientFromEnvironment } from '@/lib/hermes-client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

const startSchema = z.object({
  periodDays: z.union([z.literal(7), z.literal(28), z.literal(90)]).default(28),
}).strict()

function unavailableStatus(reason: string): number {
  return reason === 'TIMEOUT' ? 504
    : reason === 'CLIENT_DISABLED' ? 503
      : reason === 'INVALID_RESPONSE' ? 400 : 502
}

/**
 * A signed-in shop owner starts an analysis of their own shop. The owner id
 * is derived from the session, never accepted from the request body.
 */
export async function POST(request: NextRequest) {
  return route(async () => {
    const user = await requireSeller('Sign in to analyse your shop')
    const body = await request.json().catch(() => null)
    const parsed = startSchema.safeParse(body ?? {})
    if (!parsed.success) throw new ApiError(400, 'Choose a 7, 28 or 90 day reporting period')

    const shop = await db.businessProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, moderationStatus: true },
    })
    if (!shop) throw new ApiError(404, 'Create your Mudaala shop before requesting a performance analysis')
    if (!process.env.HERMES_MERCHANT_CAPABILITY_SECRET || Buffer.byteLength(process.env.HERMES_MERCHANT_CAPABILITY_SECRET, 'utf8') < 32) {
      throw new ApiError(503, 'Merchant performance analysis is not configured yet')
    }

    const client = hermesClientFromEnvironment()
    if (!client.isConfigured()) throw new ApiError(503, 'Merchant performance analysis is temporarily unavailable')

    const rate = await hitMerchantAnalysisLimit(`hermes:merchant-analysis:${user.id}`, 3, 15 * 60_000)
    if (!rate.ok) throw new ApiError(429, 'You have requested several shop analyses. Try again later.')

    const capability = createMerchantAnalyticsCapability(user.id, parsed.data.periodDays)
    const submitted = await client.submitMerchantPerformanceOperation(
      'Analyse my shop performance for this reporting period. Use the Mudaala merchant performance tool once. Explain the strongest evidence, important gaps, and practical improvements. Distinguish views and contact taps from completed transactions; do not infer sales.',
      {
        capability,
        periodDays: parsed.data.periodDays,
      },
    )
    if (!submitted.ok) {
      throw new ApiError(unavailableStatus(submitted.reason), 'Mudaala could not start the performance analysis')
    }

    return jsonOk({
      task_id: submitted.data.task_id,
      status: submitted.data.status,
      task_access_token: createMerchantTaskAccessCapability(user.id, submitted.data.task_id),
      reporting_period_days: parsed.data.periodDays,
    }, 202)
  })
}

/**
 * Poll only a task token minted for this signed-in merchant. Task ids alone
 * are not sufficient: the encrypted access capability binds the task to the
 * current user and is checked before the service credential reads Hermes.
 */
export async function GET(request: NextRequest) {
  return route(async () => {
    const user = await requireSeller('Sign in to view your performance analysis')
    const taskId = request.nextUrl.searchParams.get('taskId') ?? ''
    const accessToken = request.headers.get('x-mudaala-hermes-task-access') ?? ''
    if (!verifyMerchantTaskAccessCapability(accessToken, user.id, taskId)) {
      throw new ApiError(404, 'Performance analysis not found')
    }

    const client = hermesClientFromEnvironment()
    if (!client.isConfigured()) throw new ApiError(503, 'Merchant performance analysis is temporarily unavailable')
    const result = await client.readTask(taskId)
    if (!result.ok) {
      throw new ApiError(unavailableStatus(result.reason), 'Mudaala could not retrieve the performance analysis')
    }

    return jsonOk({
      task: {
        task_id: result.data.task_id,
        status: result.data.status,
        result: result.data.result ?? null,
        refusal_reason: result.data.refusal_reason ?? null,
        attempts: result.data.attempts,
        created_at: result.data.created_at,
        finished_at: result.data.finished_at ?? null,
      },
    })
  })
}
