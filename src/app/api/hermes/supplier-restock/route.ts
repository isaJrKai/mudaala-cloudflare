import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit as hitSupplierRestockLimit } from '@/lib/rate-limit'
import {
  createMerchantTaskAccessCapability,
  createSupplierRestockCapability,
  verifyMerchantTaskAccessCapability,
} from '@/lib/hermes-merchant-capability'
import { hermesClientFromEnvironment } from '@/lib/hermes-client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

const startSchema = z.object({}).strict()
const MAX_START_BODY_BYTES = 1024

async function readStartBody(request: Request): Promise<unknown> {
  const declaredLength = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_START_BODY_BYTES) {
    throw new ApiError(413, 'The supplier restock request is too large')
  }

  if (!request.body) return {}
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > MAX_START_BODY_BYTES) {
        await reader.cancel('supplier restock request too large')
        throw new ApiError(413, 'The supplier restock request is too large')
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(400, 'The supplier restock request could not be read')
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (bytes.length === 0) return {}
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
  } catch {
    throw new ApiError(400, 'The supplier restock request must contain valid JSON')
  }
}

function unavailableStatus(reason: string): number {
  return reason === 'TIMEOUT' ? 504
    : reason === 'CLIENT_DISABLED' ? 503
      : reason === 'INVALID_RESPONSE' ? 400 : 502
}

/**
 * A signed-in retailer starts a read-only comparison of their accepted
 * supplier partnerships against their own tracked inventory. Identity is
 * session-derived; no retailer or supplier identifier is accepted in JSON.
 */
export async function POST(request: NextRequest) {
  return route(async () => {
    const user = await requireSeller('Sign in to review restocking with your suppliers')
    const body = await readStartBody(request)
    const parsed = startSchema.safeParse(body)
    if (!parsed.success) throw new ApiError(400, 'This restock request does not accept retailer or supplier identifiers')

    const shop = await db.businessProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, moderationStatus: true },
    })
    if (!shop || shop.moderationStatus !== 'ACTIVE') {
      throw new ApiError(403, 'An active Mudaala shop is required to review supplier restocking')
    }
    const secret = process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new ApiError(503, 'Supplier restocking is not configured yet')
    }

    const client = hermesClientFromEnvironment()
    if (!client.isConfigured()) throw new ApiError(503, 'Supplier restocking is temporarily unavailable')

    const rate = await hitSupplierRestockLimit('hermes:supplier-restock:' + user.id, 3, 15 * 60_000)
    if (!rate.ok) throw new ApiError(429, 'You have requested several restock reviews. Try again later.')

    const capability = createSupplierRestockCapability(user.id)
    const submitted = await client.submitSupplierRestockOperation(
      'Review my own tracked inventory against my accepted Mudaala supplier partnerships. Identify products at or below their reorder levels, compare only products and terms explicitly included in accepted partnership snapshots, and explain any blockers. Do not invent product matches, supplier availability, target stock, order quantities or totals. This is a read-only analysis: do not create orders, reservations, messages, notifications, payments or stock changes.',
      { capability },
    )
    if (!submitted.ok) {
      throw new ApiError(unavailableStatus(submitted.reason), 'Mudaala could not start the supplier restock review')
    }
    if (!/^task-[0-9a-f]{16}$/.test(submitted.data.task_id) || typeof submitted.data.status !== 'string') {
      throw new ApiError(502, 'Mudaala returned an invalid supplier restock task reference')
    }

    return jsonOk({
      task_id: submitted.data.task_id,
      status: submitted.data.status,
      task_access_token: createMerchantTaskAccessCapability(user.id, submitted.data.task_id),
    }, 202)
  })
}

/** Poll only a task capability minted for this currently signed-in retailer. */
export async function GET(request: NextRequest) {
  return route(async () => {
    const user = await requireSeller('Sign in to view your supplier restock review')
    const taskId = request.nextUrl.searchParams.get('taskId') ?? ''
    const accessToken = request.headers.get('x-mudaala-hermes-task-access') ?? ''
    if (!verifyMerchantTaskAccessCapability(accessToken, user.id, taskId)) {
      throw new ApiError(404, 'Supplier restock review not found')
    }

    const client = hermesClientFromEnvironment()
    if (!client.isConfigured()) throw new ApiError(503, 'Supplier restocking is temporarily unavailable')
    const result = await client.readTask(taskId)
    if (!result.ok) {
      throw new ApiError(unavailableStatus(result.reason), 'Mudaala could not retrieve the supplier restock review')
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
