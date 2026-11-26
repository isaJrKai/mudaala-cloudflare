import { createHash } from 'node:crypto'
import { describe, expect, it } from 'bun:test'
import { hashSessionToken } from './session-token.ts'

describe('session token digest', () => {
  it('stores a stable SHA-256 digest instead of the raw bearer token', () => {
    const token = 'opaque-session-token-for-test'
    const digest = hashSessionToken(token)
    expect(digest).toBe(createHash('sha256').update(token, 'utf8').digest('hex'))
    expect(digest).toHaveLength(64)
    expect(digest).not.toBe(token)
  })

  it('produces distinct digests for distinct tokens', () => {
    expect(hashSessionToken('session-a')).not.toBe(hashSessionToken('session-b'))
  })
})
