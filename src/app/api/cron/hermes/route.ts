import { createHash, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { hermesClientFromEnvironment } from '@/lib/hermes-client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

function isAuthorisedCronRequest(request: NextRequest): boolean {
  const configured = process.env.CRON_SECRET
  const presented = request.headers.get('x-cron-secret')
  if (!configured || !presented) return false

  const expectedDigest = createHash('sha256').update(configured).digest()
  const presentedDigest = createHash('sha256').update(presented).digest()
  return timingSafeEqual(expectedDigest, presentedDigest)
}

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  })
}

/**
 * Protected, fixed-scope entry point for the first internal Nous Hermes task.
 * It is intentionally not wired to a recurring schedule yet.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorisedCronRequest(request)) {
    return privateJson({ ok: false, error: 'unauthorised' }, 403)
  }

  const client = hermesClientFromEnvironment()
  if (!client.isConfigured()) {
    return privateJson({ ok: false, error: 'hermes_integration_disabled' }, 503)
  }

  // One bounded check per UTC hour. Repeated delivery of the same scheduled
  // event reuses the durable task instead of starting and billing it twice.
  const hourBucket = new Date().toISOString().slice(0, 13)
  const idempotencyKey = `mudaala-platform-check-${hourBucket}`
  const result = await client.submitPlatformOperation(
    'Check Mudaala application and database health, then review current aggregate platform activity. Use only the configured read-only Mudaala tools. Summarise verified findings, identify unavailable data, and do not claim to have changed anything.',
    {
      idempotencyKey,
      budget: {
        max_steps: 4,
        max_seconds: 45,
        max_tool_calls: 2,
        max_model_tokens: 512,
      },
    },
  )

  if (!result.ok) {
    const status = result.reason === 'TIMEOUT' ? 504
      : result.reason === 'CLIENT_DISABLED' ? 503
        : result.reason === 'INVALID_RESPONSE' ? 400 : 502
    return privateJson({ ok: false, error: result.reason.toLowerCase() }, status)
  }

  return privateJson({ ok: true, ...result.data }, 202)
}

/** Poll a task created by POST without exposing the control-plane credentials. */
export async function GET(request: NextRequest) {
  if (!isAuthorisedCronRequest(request)) {
    return privateJson({ ok: false, error: 'unauthorised' }, 403)
  }

  const taskId = request.nextUrl.searchParams.get('taskId') ?? ''
  if (!/^task-[0-9a-f]{16}$/.test(taskId)) {
    return privateJson({ ok: false, error: 'invalid_task_id' }, 400)
  }

  const client = hermesClientFromEnvironment()
  if (!client.isConfigured()) {
    return privateJson({ ok: false, error: 'hermes_integration_disabled' }, 503)
  }

  const result = await client.readTask(taskId)
  if (!result.ok) {
    const status = result.reason === 'TIMEOUT' ? 504
      : result.reason === 'CLIENT_DISABLED' ? 503
        : result.reason === 'INVALID_RESPONSE' ? 400 : 502
    return privateJson({ ok: false, error: result.reason.toLowerCase() }, status)
  }

  return privateJson({ ok: true, task: result.data })
}
