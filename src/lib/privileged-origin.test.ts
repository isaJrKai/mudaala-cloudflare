import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { requiresExplicitOriginForMutation } from './privileged-origin'

describe('explicit Origin requirement for privileged mutations', () => {
  it('covers admin routes and nested actions', () => {
    assert.equal(requiresExplicitOriginForMutation('/api/admin'), true)
    assert.equal(requiresExplicitOriginForMutation('/api/admin/people/id/restriction'), true)
    assert.equal(requiresExplicitOriginForMutation('/api/admin/audit/export'), true)
  })

  it('covers advanced database settings and moderator appeal actions', () => {
    assert.equal(requiresExplicitOriginForMutation('/api/settings/postgres'), true)
    assert.equal(requiresExplicitOriginForMutation('/api/settings/postgres/test'), true)
    assert.equal(requiresExplicitOriginForMutation('/api/appeals/case-123'), true)
  })

  it('does not impose a browser Origin requirement on ordinary or machine APIs', () => {
    assert.equal(requiresExplicitOriginForMutation('/api/auth/login'), false)
    assert.equal(requiresExplicitOriginForMutation('/api/cron/sweep'), false)
    assert.equal(requiresExplicitOriginForMutation('/api/telegram/webhook'), false)
    assert.equal(requiresExplicitOriginForMutation('/api/my/sales'), false)
  })
})
