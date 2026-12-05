import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { hashSessionToken, isLegacySessionToken } from './session-token'

describe('hashSessionToken', () => {
  it('returns a deterministic 64-character SHA-256 hex digest', () => {
    const digest = hashSessionToken('a'.repeat(64))
    assert.match(digest, /^sha256:[a-f0-9]{64}$/)
    assert.equal(hashSessionToken('a'.repeat(64)), digest)
  })

  it('does not return the bearer token or collide across distinct tokens', () => {
    const first = 'a'.repeat(64)
    const second = 'b'.repeat(64)
    assert.notEqual(hashSessionToken(first), first)
    assert.notEqual(hashSessionToken(first), hashSessionToken(second))
  })
})

describe('isLegacySessionToken', () => {
  it('accepts only the original 32-byte lowercase hexadecimal token format', () => {
    assert.equal(isLegacySessionToken('a'.repeat(64)), true)
    assert.equal(isLegacySessionToken('A'.repeat(64)), false)
    assert.equal(isLegacySessionToken('sha256:' + 'a'.repeat(64)), false)
    assert.equal(isLegacySessionToken('a'.repeat(63)), false)
    assert.equal(isLegacySessionToken('g'.repeat(64)), false)
  })
})
