import assert from 'node:assert/strict'
import { randomInt, randomBytes, randomUUID } from 'node:crypto'
import { db, withRequestDb } from '../src/lib/db'
import { hashSessionToken } from '../src/lib/session-token'
import { assertDisposableDatabase } from './lib/assert-disposable-database'

assertDisposableDatabase()

const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const CRON_SECRET = process.env.CRON_SECRET
if (!CRON_SECRET) throw new Error('CRON_SECRET is required for supplier restock API tests')
const prefix = 'supplier_restock_api_test_' + randomBytes(5).toString('hex') + '_'
const userIds: string[] = []

function phone(): string {
  return '+2567' + randomInt(0, 100_000_000).toString().padStart(8, '0')
}

async function createActor(label: string): Promise<{ id: string; token: string }> {
  const rawToken = randomBytes(32).toString('hex')
  const user = await db.user.create({
    data: {
      phone: phone(),
      name: prefix + label,
      passwordHash: 'test-only-not-a-login-secret',
    },
    select: { id: true },
  })
  userIds.push(user.id)
  await db.session.create({
    data: {
      id: hashSessionToken(rawToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  })
  return { id: user.id, token: rawToken }
}

async function requestJson(path: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers)
  headers.set('content-type', 'application/json')
  headers.set('origin', BASE)
  if (token) headers.set('authorization', 'Bearer ' + token)
  const response = await fetch(BASE + path, { ...options, headers })
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

async function main(): Promise<void> {
  await withRequestDb(async () => {
    const owner = await createActor('owner')
    const outsider = await createActor('outsider')
    const idempotencyKey = randomUUID()
    const payload = {
      idempotencyKey,
      matches: [{
        businessProductId: 'opaque-local-product',
        partnershipId: 'opaque-accepted-partnership',
        supplierProductId: 'opaque-accepted-supplier-product',
      }],
    }

    const unauthenticated = await requestJson('/api/my/supplier-restock-reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    assert.equal(unauthenticated.status, 401, 'unauthenticated callers cannot queue restock reviews')

    const submitted = await requestJson('/api/my/supplier-restock-reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, owner.token)
    assert.equal(submitted.status, 202, 'authenticated owner can queue a restock review')
    assert.equal(submitted.body.replayed, false)
    const taskId = submitted.body.task?.id
    assert.ok(typeof taskId === 'string' && taskId.length > 0)

    const replay = await requestJson('/api/my/supplier-restock-reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, owner.token)
    assert.equal(replay.status, 200, 'idempotent retry returns the existing task')
    assert.equal(replay.body.replayed, true)
    assert.equal(replay.body.task.id, taskId)

    const ownerRead = await requestJson('/api/my/supplier-restock-reviews/' + encodeURIComponent(taskId), {}, owner.token)
    assert.equal(ownerRead.status, 200)
    assert.equal(ownerRead.body.task.id, taskId)
    assert.equal(ownerRead.body.task.status, 'queued')
    assert.equal(ownerRead.body.events.length, 1)
    assert.equal(ownerRead.body.events[0].eventType, 'task_created')

    const foreignRead = await requestJson('/api/my/supplier-restock-reviews/' + encodeURIComponent(taskId), {}, outsider.token)
    assert.equal(foreignRead.status, 404, 'another account cannot read the review or its private payload')
    const foreignCancel = await requestJson('/api/my/supplier-restock-reviews/' + encodeURIComponent(taskId), {
      method: 'DELETE',
    }, outsider.token)
    assert.equal(foreignCancel.status, 404, 'another account cannot cancel the review')

    const cancelled = await requestJson('/api/my/supplier-restock-reviews/' + encodeURIComponent(taskId), {
      method: 'DELETE',
    }, owner.token)
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.task.status, 'cancelled')

    const wrongCron = await fetch(BASE + '/api/cron/supplier-restock-reviews', {
      method: 'POST',
      headers: { 'x-cron-secret': 'not-the-cron-secret' },
    })
    assert.equal(wrongCron.status, 403, 'supplier worker endpoint rejects invalid cron credentials')

    const authorisedCron = await fetch(BASE + '/api/cron/supplier-restock-reviews', {
      method: 'POST',
      headers: { 'x-cron-secret': CRON_SECRET! },
    })
    assert.equal(authorisedCron.status, 200, 'authorised scheduled worker endpoint accepts the bounded run')
    const cronBody = await authorisedCron.json() as Record<string, unknown>
    assert.equal(cronBody.processed, 0, 'cancelled task is not picked up by the scheduled worker')
    assert.equal(cronBody.succeeded, 0)
    assert.equal(cronBody.failed, 0)
    assert.equal(cronBody.retryScheduled, 0)
    assert.equal(cronBody.leaseLost, 0)

    console.log('Supplier restock API checks passed: authentication, idempotency, owner-only reads/cancellation and secret-protected scheduling.')
  }, { disconnectTimeoutMs: 5_000 })
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
}).finally(async () => {
  // This runner uses a disposable CI database. Bound fixture cleanup and the
  // final adapter shutdown so a lingering PrismaPg handle cannot stall CI.
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      (async () => {
        if (userIds.length) {
          await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
        }
        await db.$disconnect().catch(() => undefined)
      })(),
      new Promise<void>((resolve) => {
        cleanupTimer = setTimeout(resolve, 5_000)
      }),
    ])
  } finally {
    if (cleanupTimer) clearTimeout(cleanupTimer)
  }
  process.exit(process.exitCode ?? 0)
})
