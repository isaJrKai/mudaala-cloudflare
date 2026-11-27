import { describe, expect, it } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import { replaceTenantSession } from './tenant-query-cache'

describe('tenant query cache isolation', () => {
  it('removes all previous-account dashboard and product data before installing the new session', () => {
    const queryClient = new QueryClient()
    const oldUser = { id: 'user-a', name: 'User A', phone: '+256700000001', country: 'UG', createdAt: '2026-01-01T00:00:00.000Z' }
    const newUser = { id: 'user-b', name: 'User B', phone: '+256700000002', country: 'UG', createdAt: '2026-01-02T00:00:00.000Z', isAdmin: false }

    queryClient.setQueryData(['session'], { user: oldUser })
    queryClient.setQueryData(['home'], { user: { firstName: 'User A' }, stats: { activeListings: 99 } })
    queryClient.setQueryData(['business-products'], { products: [{ id: 'private-product-a' }] })
    queryClient.setQueryData(['business-sales'], { pages: [{ sales: [{ id: 'private-sale-a' }] }] })

    replaceTenantSession(queryClient, newUser)

    expect(queryClient.getQueryData(['home'])).toBeUndefined()
    expect(queryClient.getQueryData(['business-products'])).toBeUndefined()
    expect(queryClient.getQueryData(['business-sales'])).toBeUndefined()
    expect(queryClient.getQueryData(['session'])).toEqual({ user: newUser })
    queryClient.clear()
  })
})
