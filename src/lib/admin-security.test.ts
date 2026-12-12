import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ADMIN_PASSWORD_SESSION_MAX_AGE_MS,
  hasFreshAdminPasswordSession,
} from './admin-security'

describe('admin password-session reauthentication gate', () => {
  const now = Date.UTC(2026, 11, 12, 12, 0, 0)

  it('accepts a password session inside the one-hour window', () => {
    assert.equal(hasFreshAdminPasswordSession({
      authMethod: 'PASSWORD',
      createdAt: new Date(now - 30 * 60 * 1000),
    }, now), true)
  })

  it('accepts the exact one-hour boundary', () => {
    assert.equal(hasFreshAdminPasswordSession({
      authMethod: 'PASSWORD',
      createdAt: new Date(now - ADMIN_PASSWORD_SESSION_MAX_AGE_MS),
    }, now), true)
  })

  it('rejects stale password sessions', () => {
    assert.equal(hasFreshAdminPasswordSession({
      authMethod: 'PASSWORD',
      createdAt: new Date(now - ADMIN_PASSWORD_SESSION_MAX_AGE_MS - 1),
    }, now), false)
  })

  it('rejects Google or other non-password sessions for admin access', () => {
    assert.equal(hasFreshAdminPasswordSession({
      authMethod: 'GOOGLE',
      createdAt: new Date(now - 1000),
    }, now), false)
  })

  it('rejects a session timestamp in the future', () => {
    assert.equal(hasFreshAdminPasswordSession({
      authMethod: 'PASSWORD',
      createdAt: new Date(now + 1000),
    }, now), false)
  })
})
