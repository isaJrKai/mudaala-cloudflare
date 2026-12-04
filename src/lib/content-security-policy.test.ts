import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildContentSecurityPolicy } from './content-security-policy'

describe('buildContentSecurityPolicy', () => {
  it('uses a per-request nonce and strict-dynamic without unsafe-inline scripts in production', () => {
    const policy = buildContentSecurityPolicy('test-nonce', { NODE_ENV: 'production' })
    assert.match(policy, /script-src[^;]*'nonce-test-nonce'/)
    assert.match(policy, /script-src[^;]*'strict-dynamic'/)
    assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/)
    assert.match(policy, /style-src 'self' 'unsafe-inline'/)
  })

  it('preserves the configured preview frame ancestor and development eval requirement', () => {
    const policy = buildContentSecurityPolicy('dev-nonce', {
      NODE_ENV: 'development',
      FRAME_ANCESTORS: "'self' https://preview.example.test",
    })
    assert.match(policy, /script-src[^;]*'unsafe-eval'/)
    assert.match(policy, /frame-ancestors 'self' https:\/\/preview\.example\.test/)
  })
})


describe('frameOptionsForAncestors', () => {
  it('mirrors strict none/self policies for legacy browsers', async () => {
    const { frameOptionsForAncestors } = await import('./content-security-policy')
    assert.equal(frameOptionsForAncestors({ FRAME_ANCESTORS: "'none'" }), 'DENY')
    assert.equal(frameOptionsForAncestors({ FRAME_ANCESTORS: "'self'" }), 'SAMEORIGIN')
    assert.equal(frameOptionsForAncestors({ FRAME_ANCESTORS: "'self' https://preview.example.test" }), null)
  })
})
