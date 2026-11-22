import { expect, test } from 'bun:test'
import {
  createMerchantAnalyticsCapability,
  createMerchantTaskAccessCapability,
  createSupplierRestockCapability,
  verifyMerchantAnalyticsCapability,
  verifyMerchantTaskAccessCapability,
  verifySupplierRestockCapability,
} from './hermes-merchant-capability'

const SECRET = 'test-capability-key-with-at-least-32-bytes'

function withSecret(run: () => void) {
  const previous = process.env.HERMES_MERCHANT_CAPABILITY_SECRET
  process.env.HERMES_MERCHANT_CAPABILITY_SECRET = SECRET
  try {
    run()
  } finally {
    if (previous === undefined) delete process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    else process.env.HERMES_MERCHANT_CAPABILITY_SECRET = previous
  }
}

test('merchant analytics capability is encrypted, scoped and period bounded', () => {
  withSecret(() => {
    const ownerId = 'private-user-id-123'
    const token = createMerchantAnalyticsCapability(ownerId, 28)
    expect(token).not.toContain(ownerId)
    expect(token.startsWith('v1.')).toBe(true)
    expect(verifyMerchantAnalyticsCapability(token)).toMatchObject({
      scope: 'merchant_analytics:read',
      sub: ownerId,
      periodDays: 28,
    })
  })
})

test('merchant analytics capability cannot be used for another owner or modified token', () => {
  withSecret(() => {
    const token = createMerchantAnalyticsCapability('owner-a', 7)
    expect(verifyMerchantAnalyticsCapability(token)?.sub).toBe('owner-a')
    const parts = token.split('.')
    const tag = parts[3] ?? ''
    parts[3] = (tag[0] === 'a' ? 'b' : 'a') + tag.slice(1)
    const changed = parts.join('.')
    expect(verifyMerchantAnalyticsCapability(changed)).toBeNull()
  })
})

test('task access capability is bound to the signed-in owner and exact task id', () => {
  withSecret(() => {
    const taskId = 'task-0123456789abcdef'
    const token = createMerchantTaskAccessCapability('owner-a', taskId)
    expect(verifyMerchantTaskAccessCapability(token, 'owner-a', taskId)).toBe(true)
    expect(verifyMerchantTaskAccessCapability(token, 'owner-b', taskId)).toBe(false)
    expect(verifyMerchantTaskAccessCapability(token, 'owner-a', 'task-fedcba9876543210')).toBe(false)
  })
})

test('capability creation fails closed when secret is missing or weak', () => {
  const previous = process.env.HERMES_MERCHANT_CAPABILITY_SECRET
  try {
    delete process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    expect(() => createMerchantAnalyticsCapability('owner-a', 7)).toThrow(/at least 32 bytes/)
    process.env.HERMES_MERCHANT_CAPABILITY_SECRET = 'too-short'
    expect(() => createMerchantAnalyticsCapability('owner-a', 7)).toThrow(/at least 32 bytes/)
  } finally {
    if (previous === undefined) delete process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    else process.env.HERMES_MERCHANT_CAPABILITY_SECRET = previous
  }
})


test('supplier restock capability is encrypted, retailer-scoped, short-lived and purpose-bound', () => {
  withSecret(() => {
    const retailerId = 'retailer-private-id-123'
    const token = createSupplierRestockCapability(retailerId)
    expect(token).not.toContain(retailerId)
    expect(token.startsWith('v1.')).toBe(true)
    expect(verifySupplierRestockCapability(token)).toMatchObject({
      scope: 'supplier_restock:read',
      sub: retailerId,
    })
    expect(verifyMerchantAnalyticsCapability(token)).toBeNull()
  })
})

test('supplier restock capability rejects tampering and malformed tokens', () => {
  withSecret(() => {
    const token = createSupplierRestockCapability('retailer-a')
    const parts = token.split('.')
    const tag = parts[3] ?? ''
    parts[3] = (tag[0] === 'a' ? 'b' : 'a') + tag.slice(1)
    expect(verifySupplierRestockCapability(parts.join('.'))).toBeNull()
    expect(verifySupplierRestockCapability('not-a-capability')).toBeNull()
  })
})

test('supplier restock capability creation fails closed when secret is missing or weak', () => {
  const previous = process.env.HERMES_MERCHANT_CAPABILITY_SECRET
  try {
    delete process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    expect(() => createSupplierRestockCapability('retailer-a')).toThrow(/at least 32 bytes/)
    process.env.HERMES_MERCHANT_CAPABILITY_SECRET = 'too-short'
    expect(() => createSupplierRestockCapability('retailer-a')).toThrow(/at least 32 bytes/)
  } finally {
    if (previous === undefined) delete process.env.HERMES_MERCHANT_CAPABILITY_SECRET
    else process.env.HERMES_MERCHANT_CAPABILITY_SECRET = previous
  }
})


test('supplier restock capability expires after its short lifetime', () => {
  withSecret(() => {
    const realNow = Date.now
    const issuedAt = realNow()
    try {
      Date.now = () => issuedAt
      const token = createSupplierRestockCapability('retailer-expiry-test')
      Date.now = () => issuedAt + 16 * 60 * 1000
      expect(verifySupplierRestockCapability(token)).toBeNull()
    } finally {
      Date.now = realNow
    }
  })
})
