import { describe, expect, test } from 'bun:test'
import { createHermesClient, hermesConfigFromEnv, signHermesRequest, type HermesClientConfig } from './hermes-client'

const CONFIG: HermesClientConfig = {
  url: 'https://hermes.internal',
  callerId: 'svc-mudaala-operations',
  secretId: 'ops-key-1',
  secret: 'test-only-hermes-secret',
}
describe('Hermes client configuration', () => {
  test('disabled by default and requires every credential', () => {
    expect(hermesConfigFromEnv({})).toBeNull()
    expect(hermesConfigFromEnv({
      HERMES_CONTROL_PLANE_ENABLED: 'true',
      HERMES_CONTROL_PLANE_URL: 'https://hermes.internal',
      HERMES_CONTROL_PLANE_CALLER_ID: 'svc-mudaala-operations',
      HERMES_CONTROL_PLANE_SECRET_ID: 'ops-key-1',
    })).toBeNull()
  })
  test('refuses non-HTTPS remote URLs', () => {
    expect(hermesConfigFromEnv({
      HERMES_CONTROL_PLANE_ENABLED: 'true',
      HERMES_CONTROL_PLANE_URL: 'http://hermes.example.com',
      HERMES_CONTROL_PLANE_CALLER_ID: 'svc-mudaala-operations',
      HERMES_CONTROL_PLANE_SECRET_ID: 'ops-key-1',
      HERMES_CONTROL_PLANE_SECRET: 'secret',
    })).toBeNull()
  })
  test('accepts local development HTTP only', () => {
    expect(hermesConfigFromEnv({
      HERMES_CONTROL_PLANE_ENABLED: 'true',
      HERMES_CONTROL_PLANE_URL: 'http://localhost:8100',
      HERMES_CONTROL_PLANE_CALLER_ID: 'svc-mudaala-operations',
      HERMES_CONTROL_PLANE_SECRET_ID: 'ops-key-1',
      HERMES_CONTROL_PLANE_SECRET: 'secret',
    })?.url).toBe('http://localhost:8100')
  })
})
describe('Hermes HMAC client', () => {
  test('submits the governed task contract to the control plane', async () => {
    let captured: { url?: string; headers?: Headers; body?: string } = {}
    const fetchImpl: typeof fetch = async (input, init) => {
      captured = { url: String(input), headers: new Headers(init?.headers), body: String(init?.body ?? '') }
      return new Response(JSON.stringify({ task_id: 'task-0123456789abcdef', status: 'QUEUED' }), { status: 200 })
    }
    const client = createHermesClient(CONFIG, { fetchImpl, nowSeconds: () => 1_800_000_000 })
    const result = await client.submitPlatformOperation('Check Mudaala platform health', { idempotencyKey: 'task-req-0001' })
    expect(result.ok).toBe(true)
    expect(captured.url).toBe('https://hermes.internal/v1/tasks')
    expect(captured.headers?.get('x-hermes-caller')).toBe(CONFIG.callerId)
    expect(captured.headers?.get('x-hermes-secret-id')).toBe(CONFIG.secretId)
    const body = JSON.parse(captured.body ?? '{}')
    expect(body.task_type).toBe('RUN_PLATFORM_OPERATION')
    expect(body.skill_id).toBe('msk-010')
    expect(body.budget.max_model_tokens).toBe(256)
    expect(body.payload.request).toBe('Check Mudaala platform health')
    expect(body.submitted_by).toBeUndefined()
  })
  test('submits merchant performance with an owner-scoped capability and dedicated skill', async () => {
    let captured: { body?: string } = {}
    const fetchImpl: typeof fetch = async (_input, init) => {
      captured = { body: String(init?.body ?? '') }
      return new Response(JSON.stringify({ task_id: 'task-0123456789abcdef', status: 'QUEUED' }), { status: 202 })
    }
    const client = createHermesClient(CONFIG, { fetchImpl, nowSeconds: () => 1_800_000_000 })
    const capability = 'v1.' + 'a'.repeat(72)
    const result = await client.submitMerchantPerformanceOperation(
      'Analyse my shop',
      { capability, periodDays: 28, idempotencyKey: 'merchant-task-0001' },
    )
    expect(result.ok).toBe(true)
    const body = JSON.parse(captured.body ?? '{}')
    expect(body.task_type).toBe('RUN_MERCHANT_PERFORMANCE_ANALYSIS')
    expect(body.skill_id).toBe('msk-011')
    expect(body.purpose).toBe('MERCHANT_PERFORMANCE')
    expect(body.payload.context).toEqual({ merchant_capability: capability, period_days: 28 })
    expect(body.budget.max_model_tokens).toBe(512)
    expect(body.submitted_by).toBeUndefined()
  })
  test('rejects malformed merchant capabilities before network access', async () => {
    let calls = 0
    const client = createHermesClient(CONFIG, { fetchImpl: async () => { calls++; return new Response('{}') } })
    const result = await client.submitMerchantPerformanceOperation(
      'Analyse my shop',
      { capability: 'bad', periodDays: 28 },
    )
    expect(result).toEqual({ ok: false, reason: 'INVALID_RESPONSE' })
    expect(calls).toBe(0)
  })
  test('HMAC signs exact request method, path, timestamp and body', async () => {
    const signed = await signHermesRequest(CONFIG, {
      method: 'GET',
      path: '/v1/tasks/task-0123456789abcdef',
      timestamp: '1800000000',
      body: '',
      nonce: 'hm-test-nonce',
    })
    expect(signed['x-hermes-signature']).toMatch(/^[a-f0-9]{64}$/)
    expect(signed['x-hermes-nonce']).toBe('hm-test-nonce')
    const bodyHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(''))
    const bodyHashHex = [...new Uint8Array(bodyHash)].map((value) => value.toString(16).padStart(2, '0')).join('')
    const canonical = [CONFIG.callerId, CONFIG.secretId, 'GET', '/v1/tasks/task-0123456789abcdef', '1800000000', 'hm-test-nonce', bodyHashHex].join('\n')
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(CONFIG.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonical))
    const expected = [...new Uint8Array(signature)].map((value) => value.toString(16).padStart(2, '0')).join('')
    expect(signed['x-hermes-signature']).toBe(expected)
  })
  test('rejects malformed task ids before network access', async () => {
    let calls = 0
    const client = createHermesClient(CONFIG, { fetchImpl: async () => { calls++; return new Response('{}') } })
    expect(await client.readTask('../admin')).toEqual({ ok: false, reason: 'INVALID_RESPONSE' })
    expect(calls).toBe(0)
  })
  test('disabled integration makes no network request', async () => {
    let calls = 0
    const client = createHermesClient(null, { fetchImpl: async () => { calls++; return new Response('{}') } })
    expect(await client.submitPlatformOperation('hello')).toEqual({ ok: false, reason: 'CLIENT_DISABLED' })
    expect(calls).toBe(0)
  })
})


test('submits a supplier restock analysis using only the encrypted retailer capability', async () => {
  let captured: { body?: string } = {}
  const fetchImpl: typeof fetch = async (_input, init) => {
    captured = { body: String(init?.body ?? '') }
    return new Response(JSON.stringify({ task_id: 'task-0123456789abcdef', status: 'QUEUED' }), { status: 202 })
  }
  const client = createHermesClient(CONFIG, { fetchImpl, nowSeconds: () => 1_800_000_000 })
  const capability = 'v1.' + 'r'.repeat(72)
  const result = await client.submitSupplierRestockOperation(
    'Compare my inventory with accepted supplier terms',
    { capability, idempotencyKey: 'restock-task-0001' },
  )
  expect(result.ok).toBe(true)
  const body = JSON.parse(captured.body ?? '{}')
  expect(body.task_type).toBe('RUN_SUPPLIER_RESTOCK_ANALYSIS')
  expect(body.skill_id).toBe('msk-012')
  expect(body.purpose).toBe('SUPPLIER_RESTOCK')
  expect(body.payload.context).toEqual({ supplier_restock_capability: capability })
  expect(body.payload.retailer_id).toBeUndefined()
  expect(body.submitted_by).toBeUndefined()
  expect(body.budget.max_tool_calls).toBe(2)
})

test('rejects invalid supplier restock capabilities before making a network request', async () => {
  let calls = 0
  const client = createHermesClient(CONFIG, { fetchImpl: async () => { calls++; return new Response('{}') } })
  const result = await client.submitSupplierRestockOperation(
    'Compare stock',
    { capability: 'short' },
  )
  expect(result).toEqual({ ok: false, reason: 'INVALID_RESPONSE' })
  expect(calls).toBe(0)
})
