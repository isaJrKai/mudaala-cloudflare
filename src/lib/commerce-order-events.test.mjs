import { describe, expect, it } from 'bun:test'
import { assertCommerceOrderTransition, canTransitionCommerceOrder, commerceOrderEventDedupeKey } from './commerce-order-events'

describe('commerce order event foundation', () => {
  it('permits explicit forward lifecycle transitions', () => {
    expect(canTransitionCommerceOrder('PENDING_SELLER', 'ACCEPTED')).toBe(true)
    expect(canTransitionCommerceOrder('ACCEPTED', 'PREPARING')).toBe(true)
    expect(canTransitionCommerceOrder('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true)
    expect(canTransitionCommerceOrder('DELIVERED', 'RETURN_REQUESTED')).toBe(true)
    expect(canTransitionCommerceOrder('COMPLETED', 'ACCEPTED')).toBe(false)
    expect(canTransitionCommerceOrder('REJECTED', 'ACCEPTED')).toBe(false)
    expect(canTransitionCommerceOrder('OUT_FOR_DELIVERY', 'PREPARING')).toBe(false)
  })
  it('rejects invalid transitions rather than rewriting history', () => {
    expect(() => assertCommerceOrderTransition('COMPLETED', 'ACCEPTED'))
      .toThrow('Invalid commerce order transition: COMPLETED -> ACCEPTED')
  })
  it('builds deterministic idempotency keys scoped to an order', () => {
    expect(commerceOrderEventDedupeKey('ord_1', 'accepted-1')).toBe('ord_1:accepted-1')
    expect(commerceOrderEventDedupeKey('ord_2', 'accepted-1')).not.toBe('ord_1:accepted-1')
  })
})
