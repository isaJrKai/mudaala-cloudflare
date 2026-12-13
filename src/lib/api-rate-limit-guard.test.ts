import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateApiRateLimit, type ApiRateLimitHit } from './api-rate-limit-guard'

const request = { pathname: '/api/listings', method: 'GET', ip: '203.0.113.10' }
const isUnavailable = (error: unknown) => error instanceof Error && error.name === 'RateLimitUnavailableError'

test('non-API paths and OPTIONS preflight do not consume API budgets', async () => {
  let calls = 0
  const hit: ApiRateLimitHit = async () => {
    calls++
    return { ok: true, retryAfterSeconds: 0 }
  }

  assert.equal(await evaluateApiRateLimit({ ...request, pathname: '/shop/example' }, hit, isUnavailable), null)
  assert.equal(await evaluateApiRateLimit({ ...request, method: 'OPTIONS' }, hit, isUnavailable), null)
  assert.equal(calls, 0)
})

test('every API request consumes both the global and method/path budgets', async () => {
  const calls: Array<{ key: string; max: number; windowMs: number }> = []
  const hit: ApiRateLimitHit = async (key, max, windowMs) => {
    calls.push({ key, max, windowMs })
    return { ok: true, retryAfterSeconds: 0 }
  }

  assert.equal(await evaluateApiRateLimit(request, hit, isUnavailable), null)
  assert.deepEqual(calls, [
    { key: 'api-global:ip:203.0.113.10', max: 1800, windowMs: 60_000 },
    { key: 'api-route:ip:203.0.113.10:GET:/api/listings', max: 300, windowMs: 60_000 },
  ])
})

test('a global or route budget denial becomes HTTP 429 with the longest retry delay', async () => {
  for (const deniedIndex of [0, 1]) {
    let call = 0
    const hit: ApiRateLimitHit = async () => {
      const index = call++
      return index === deniedIndex
        ? { ok: false, retryAfterSeconds: index === 0 ? 12 : 19 }
        : { ok: true, retryAfterSeconds: 0 }
    }

    const decision = await evaluateApiRateLimit(request, hit, isUnavailable)
    assert.deepEqual(decision, { status: 429, retryAfterSeconds: deniedIndex === 0 ? 12 : 19 })
  }
})

test('shared limiter unavailability fails closed with HTTP 503', async () => {
  const hit: ApiRateLimitHit = async () => {
    const error = new Error('not exposed')
    error.name = 'RateLimitUnavailableError'
    throw error
  }

  assert.deepEqual(await evaluateApiRateLimit(request, hit, isUnavailable), {
    status: 503,
    retryAfterSeconds: 30,
  })
})

test('unexpected limiter errors are not disguised as availability failures', async () => {
  const hit: ApiRateLimitHit = async () => {
    throw new Error('unexpected programming error')
  }

  await assert.rejects(
    evaluateApiRateLimit(request, hit, isUnavailable),
    /unexpected programming error/,
  )
})
