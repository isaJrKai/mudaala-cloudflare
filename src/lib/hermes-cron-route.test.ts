import { expect, test } from 'bun:test'
import { NextRequest } from 'next/server'
import { GET, POST } from '../app/api/cron/hermes/route'

const ENV_KEYS = [
  'CRON_SECRET',
  'HERMES_CONTROL_PLANE_ENABLED',
  'HERMES_CONTROL_PLANE_URL',
  'HERMES_CONTROL_PLANE_CALLER_ID',
  'HERMES_CONTROL_PLANE_SECRET_ID',
  'HERMES_CONTROL_PLANE_SECRET',
] as const

function withHermesEnv() {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))
  process.env.CRON_SECRET = 'ci-cron-secret'
  process.env.HERMES_CONTROL_PLANE_ENABLED = 'true'
  process.env.HERMES_CONTROL_PLANE_URL = 'https://hermes-control.example'
  process.env.HERMES_CONTROL_PLANE_CALLER_ID = 'svc-mudaala-operations'
  process.env.HERMES_CONTROL_PLANE_SECRET_ID = 'ci-secret-v1'
  process.env.HERMES_CONTROL_PLANE_SECRET = 'ci-control-plane-secret'
  return () => {
    for (const key of ENV_KEYS) {
      const value = previous[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

function cronRequest(method: 'GET' | 'POST', path: string, authorised = true) {
  return new NextRequest(`https://mudaala.store${path}`, {
    method,
    headers: authorised ? { 'x-cron-secret': 'ci-cron-secret' } : {},
  })
}

test('Hermes platform check rejects unauthorised requests before contacting the control plane', async () => {
  const restore = withHermesEnv()
  const originalFetch = globalThis.fetch
  let called = false
  globalThis.fetch = (async () => {
    called = true
    return new Response('{}', { status: 200 })
  }) as typeof fetch

  try {
    const response = await POST(cronRequest('POST', '/api/cron/hermes', false))
    expect(response.status).toBe(403)
    expect(called).toBe(false)
  } finally {
    globalThis.fetch = originalFetch
    restore()
  }
})

test('Hermes platform check submits one fixed, bounded, idempotent task', async () => {
  const restore = withHermesEnv()
  const originalFetch = globalThis.fetch
  let requestBody: Record<string, unknown> | undefined
  let requestPath = ''

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestPath = String(input)
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>
    return new Response(JSON.stringify({
      task_id: 'task-0123456789abcdef',
      status: 'QUEUED',
      trace_id: 'hm-test',
    }), { status: 202, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

  try {
    const response = await POST(cronRequest('POST', '/api/cron/hermes'))
    const result = await response.json() as { ok: boolean; task_id: string; status: string }
    expect(response.status).toBe(202)
    expect(result).toMatchObject({ ok: true, task_id: 'task-0123456789abcdef', status: 'QUEUED' })
    expect(requestPath).toBe('https://hermes-control.example/v1/tasks')
    expect(requestBody).toMatchObject({
      task_type: 'RUN_PLATFORM_OPERATION',
      skill_id: 'msk-010',
      purpose: 'PLATFORM_OPERATIONS',
      budget: { max_steps: 4, max_seconds: 45, max_tool_calls: 2, max_model_tokens: 512 },
    })
    expect(String(requestBody?.idempotency_key)).toMatch(/^mudaala-platform-check-\d{4}-\d{2}-\d{2}T\d{2}$/)
    expect(JSON.stringify(requestBody)).not.toContain('admin dashboard')
  } finally {
    globalThis.fetch = originalFetch
    restore()
  }
})

test('Hermes platform check can poll the task result with the same service secret', async () => {
  const restore = withHermesEnv()
  const originalFetch = globalThis.fetch
  let requestPath = ''

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requestPath = String(input)
    return new Response(JSON.stringify({
      task_id: 'task-0123456789abcdef',
      status: 'SUCCEEDED',
      task_type: 'RUN_PLATFORM_OPERATION',
      skill_id: 'msk-010',
      purpose: 'PLATFORM_OPERATIONS',
      submitted_by: 'svc-mudaala-operations',
      attempts: 1,
      created_at: 1_800_000_000,
      result: { summary: 'Application and database are responding.', confidence: null, reason_codes: ['NOUS_HERMES_AGENT'], warnings: [] },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

  try {
    const response = await GET(cronRequest('GET', '/api/cron/hermes?taskId=task-0123456789abcdef'))
    const result = await response.json() as { ok: boolean; task: { status: string } }
    expect(response.status).toBe(200)
    expect(result).toMatchObject({ ok: true, task: { status: 'SUCCEEDED' } })
    expect(requestPath).toBe('https://hermes-control.example/v1/tasks/task-0123456789abcdef')
  } finally {
    globalThis.fetch = originalFetch
    restore()
  }
})
