import { expect, mock, test } from 'bun:test'
import { NextRequest, NextResponse } from 'next/server'

let currentUserId = 'merchant-owner-a'
let taskTokenValid = true
let rateLimitAllowed = true
const rateLimitHit = mock(async () => ({ ok: rateLimitAllowed, retryAfterSeconds: rateLimitAllowed ? 0 : 900 }))
const profileFind = mock(async () => ({ id: 'shop-a', moderationStatus: 'ACTIVE' }))
const submitMerchant = mock(async (_request: string, _options: unknown) => ({
  ok: true as const,
  status: 200,
  data: { task_id: 'task-0123456789abcdef', status: 'QUEUED' },
}))
const readTask = mock(async (_taskId: string) => ({
  ok: true as const,
  status: 200,
  data: {
    task_id: 'task-0123456789abcdef',
    status: 'SUCCEEDED',
    result: { summary: 'Your contact taps improved.', confidence: null, reason_codes: [], warnings: [] },
    refusal_reason: null,
    attempts: 1,
    created_at: 1_800_000_000,
    finished_at: 1_800_000_010,
    submitted_by: 'svc-mudaala-commerce',
    task_type: 'RUN_MERCHANT_PERFORMANCE_ANALYSIS',
    skill_id: 'msk-011',
  },
}))

class TestApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

mock.module('@/lib/api', () => ({
  ApiError: TestApiError,
  jsonOk: (data: unknown, status = 200) => NextResponse.json(data, { status }),
  requireSeller: mock(async () => ({ id: currentUserId })),
  route: async (handler: () => Promise<NextResponse>) => {
    try { return await handler() }
    catch (error) {
      if (error instanceof TestApiError) return NextResponse.json({ error: error.message }, { status: error.status })
      throw error
    }
  },
}))
mock.module('@/lib/db', () => ({
  db: { businessProfile: { findUnique: profileFind } },
}))
mock.module('@/lib/rate-limit', () => ({
  hit: rateLimitHit,
}))
mock.module('@/lib/hermes-client', () => ({
  hermesClientFromEnvironment: () => ({
    isConfigured: () => true,
    submitMerchantPerformanceOperation: submitMerchant,
    readTask,
  }),
}))
mock.module('@/lib/hermes-merchant-capability', () => ({
  createMerchantAnalyticsCapability: mock((userId: string, days: number) => `encrypted-for:${userId}:${days}`),
  createMerchantTaskAccessCapability: mock((userId: string, taskId: string) => `task-access:${userId}:${taskId}`),
  verifyMerchantTaskAccessCapability: mock((token: string, userId: string, taskId: string) =>
    taskTokenValid && token === `task-access:${userId}:${taskId}`),
}))

const { POST, GET } = await import('./route')

test('signed-in merchant can start a bounded analysis for their own shop', async () => {
  currentUserId = 'merchant-owner-a'
  process.env.HERMES_MERCHANT_CAPABILITY_SECRET = 'test-secret-with-at-least-32-bytes-for-ci'
  profileFind.mockClear()
  submitMerchant.mockClear()

  const response = await POST(new NextRequest('https://mudaala.store/api/hermes/merchant-performance', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ periodDays: 28 }),
  }))
  const body = await response.json()

  expect(response.status).toBe(202)
  expect(profileFind.mock.calls[0]?.[0].where.userId).toBe('merchant-owner-a')
  expect(submitMerchant).toHaveBeenCalledTimes(1)
  expect(submitMerchant.mock.calls[0]?.[1]).toMatchObject({
    capability: 'encrypted-for:merchant-owner-a:28',
    periodDays: 28,
  })
  expect(body.task_id).toBe('task-0123456789abcdef')
  expect(body.task_access_token).toBe('task-access:merchant-owner-a:task-0123456789abcdef')
})

test('merchant analysis is rate limited before the Hermes task is created', async () => {
  currentUserId = 'merchant-owner-a'
  rateLimitAllowed = false
  submitMerchant.mockClear()

  const response = await POST(new NextRequest('https://mudaala.store/api/hermes/merchant-performance', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ periodDays: 28 }),
  }))

  expect(response.status).toBe(429)
  expect(submitMerchant).not.toHaveBeenCalled()
  rateLimitAllowed = true
})

test('merchant task polling checks both current session owner and task capability', async () => {
  currentUserId = 'merchant-owner-a'
  taskTokenValid = true
  readTask.mockClear()

  const response = await GET(new NextRequest('https://mudaala.store/api/hermes/merchant-performance?taskId=task-0123456789abcdef', {
    headers: { 'x-mudaala-hermes-task-access': 'task-access:merchant-owner-a:task-0123456789abcdef' },
  }))
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(readTask).toHaveBeenCalledWith('task-0123456789abcdef')
  expect(body.task.result.summary).toBe('Your contact taps improved.')
  expect(JSON.stringify(body)).not.toContain('svc-mudaala-commerce')
})

test('another signed-in merchant cannot poll a different merchant task', async () => {
  currentUserId = 'merchant-owner-b'
  taskTokenValid = false
  readTask.mockClear()

  const response = await GET(new NextRequest('https://mudaala.store/api/hermes/merchant-performance?taskId=task-0123456789abcdef', {
    headers: { 'x-mudaala-hermes-task-access': 'task-access:merchant-owner-a:task-0123456789abcdef' },
  }))

  expect(response.status).toBe(404)
  expect(readTask).not.toHaveBeenCalled()
  taskTokenValid = true
})
