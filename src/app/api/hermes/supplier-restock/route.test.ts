import { expect, mock, test } from 'bun:test'
import { NextRequest, NextResponse } from 'next/server'

let currentUserId = 'retailer-owner-a'
let rateLimitAllowed = true
let clientConfigured = true
let taskAccessValid = true

const rateLimitHit = mock(async () => ({ ok: rateLimitAllowed, retryAfterSeconds: rateLimitAllowed ? 0 : 900 }))
const profileFind = mock(async () => ({ id: 'shop-a', moderationStatus: 'ACTIVE' }))
const submitRestock = mock(async (_request: string, _options: unknown) => ({
  ok: true as const,
  status: 202,
  data: { task_id: 'task-0123456789abcdef', status: 'QUEUED' },
}))
const readTask = mock(async (_taskId: string) => ({
  ok: true as const,
  status: 200,
  data: {
    task_id: 'task-0123456789abcdef',
    status: 'SUCCEEDED',
    result: { summary: 'Your low-stock products need review.', confidence: null, reason_codes: ['NOUS_HERMES_AGENT'], warnings: [] },
    refusal_reason: null,
    attempts: 1,
    created_at: 1_800_000_000,
    finished_at: 1_800_000_010,
    submitted_by: 'svc-mudaala-commerce',
    task_type: 'RUN_SUPPLIER_RESTOCK_ANALYSIS',
    skill_id: 'msk-012',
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
mock.module('@/lib/rate-limit', () => ({ hit: rateLimitHit }))
mock.module('@/lib/hermes-client', () => ({
  hermesClientFromEnvironment: () => ({
    isConfigured: () => clientConfigured,
    submitSupplierRestockOperation: submitRestock,
    readTask,
  }),
}))
mock.module('@/lib/hermes-merchant-capability', () => ({
  createSupplierRestockCapability: mock((userId: string) => `encrypted-restock-for:${userId}`),
  createMerchantTaskAccessCapability: mock((userId: string, taskId: string) => `task-access:${userId}:${taskId}`),
  verifyMerchantTaskAccessCapability: mock((token: string, userId: string, taskId: string) =>
    taskAccessValid && token === `task-access:${userId}:${taskId}`),
}))

const { POST, GET } = await import('./route')

function postRequest(body: unknown = {}) {
  return new NextRequest('https://mudaala.store/api/hermes/supplier-restock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('signed-in retailer starts a supplier restock task under their own session scope', async () => {
  currentUserId = 'retailer-owner-a'
  clientConfigured = true
  rateLimitAllowed = true
  profileFind.mockClear()
  submitRestock.mockClear()
  process.env.HERMES_MERCHANT_CAPABILITY_SECRET = 'test-secret-with-at-least-32-bytes-for-ci'

  const response = await POST(postRequest())
  const body = await response.json()

  expect(response.status).toBe(202)
  expect(profileFind.mock.calls[0]?.[0].where.userId).toBe('retailer-owner-a')
  expect(submitRestock).toHaveBeenCalledTimes(1)
  expect(submitRestock.mock.calls[0]?.[1]).toEqual({
    capability: 'encrypted-restock-for:retailer-owner-a',
  })
  expect(body.task_id).toBe('task-0123456789abcdef')
  expect(body.task_access_token).toBe('task-access:retailer-owner-a:task-0123456789abcdef')
})

test('retailer cannot choose or override retailer and supplier identities in task input', async () => {
  currentUserId = 'retailer-owner-a'
  submitRestock.mockClear()

  const response = await POST(postRequest({ retailer_id: 'victim', supplier_id: 'other-supplier' }))
  expect(response.status).toBe(400)
  expect(submitRestock).not.toHaveBeenCalled()
})

test('supplier restock is unavailable when the shop profile is not active', async () => {
  currentUserId = 'retailer-owner-a'
  profileFind.mockImplementation(async () => ({ id: 'shop-a', moderationStatus: 'HIDDEN' }))
  submitRestock.mockClear()

  const response = await POST(postRequest())
  expect(response.status).toBe(403)
  expect(submitRestock).not.toHaveBeenCalled()
  profileFind.mockImplementation(async () => ({ id: 'shop-a', moderationStatus: 'ACTIVE' }))
})

test('rate limiting happens before a Hermes task is created', async () => {
  currentUserId = 'retailer-owner-a'
  rateLimitAllowed = false
  submitRestock.mockClear()

  const response = await POST(postRequest())
  expect(response.status).toBe(429)
  expect(submitRestock).not.toHaveBeenCalled()
  rateLimitAllowed = true
})

test('disabled Hermes integration does not create a task', async () => {
  currentUserId = 'retailer-owner-a'
  clientConfigured = false
  submitRestock.mockClear()

  const response = await POST(postRequest())
  expect(response.status).toBe(503)
  expect(submitRestock).not.toHaveBeenCalled()
  clientConfigured = true
})

test('retailer can poll only the task bound to their current session', async () => {
  currentUserId = 'retailer-owner-a'
  taskAccessValid = true
  readTask.mockClear()

  const response = await GET(new NextRequest('https://mudaala.store/api/hermes/supplier-restock?taskId=task-0123456789abcdef', {
    headers: { 'x-mudaala-hermes-task-access': 'task-access:retailer-owner-a:task-0123456789abcdef' },
  }))
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(readTask).toHaveBeenCalledWith('task-0123456789abcdef')
  expect(body.task.result.summary).toBe('Your low-stock products need review.')
  expect(JSON.stringify(body)).not.toContain('svc-mudaala-commerce')
})

test('another signed-in retailer cannot poll a different retailer task', async () => {
  currentUserId = 'retailer-owner-b'
  taskAccessValid = false
  readTask.mockClear()

  const response = await GET(new NextRequest('https://mudaala.store/api/hermes/supplier-restock?taskId=task-0123456789abcdef', {
    headers: { 'x-mudaala-hermes-task-access': 'task-access:retailer-owner-a:task-0123456789abcdef' },
  }))

  expect(response.status).toBe(404)
  expect(readTask).not.toHaveBeenCalled()
  taskAccessValid = true
})


test('malformed task-start JSON is rejected without creating a Hermes task', async () => {
  currentUserId = 'retailer-owner-a'
  submitRestock.mockClear()
  const response = await POST(new NextRequest('https://mudaala.store/api/hermes/supplier-restock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  }))
  expect(response.status).toBe(400)
  expect(submitRestock).not.toHaveBeenCalled()
})

test('oversized task-start input is rejected before task creation', async () => {
  currentUserId = 'retailer-owner-a'
  submitRestock.mockClear()
  const response = await POST(new NextRequest('https://mudaala.store/api/hermes/supplier-restock', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '2048' },
    body: '{}',
  }))
  expect(response.status).toBe(413)
  expect(submitRestock).not.toHaveBeenCalled()
})
