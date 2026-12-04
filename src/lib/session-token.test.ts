import { describe, expect, test } from 'bun:test'
import { hashSessionToken } from './session-token'

describe('hashSessionToken', () => {
  test('returns a deterministic 64-character SHA-256 hex digest', () => {
    const digest = hashSessionToken('a'.repeat(64))
    expect(digest).toMatch(/^[a-f0-9]{64}$/)
    expect(hashSessionToken('a'.repeat(64))).toBe(digest)
  })

  test('does not return the bearer token or collide across distinct tokens', () => {
    const first = 'a'.repeat(64)
    const second = 'b'.repeat(64)
    expect(hashSessionToken(first)).not.toBe(first)
    expect(hashSessionToken(first)).not.toBe(hashSessionToken(second))
  })
})
