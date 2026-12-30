import { describe, expect, it } from 'bun:test'
import {
  clearLinkedBusinessProductAvailability,
  syncLinkedBusinessProductAvailability,
} from './catalogue-inventory-sync.ts'

function fakeTx(overrides: {
  product?: Record<string, unknown> | null
  variantCount?: number
  updateCount?: number
} = {}) {
  const calls: Record<string, unknown>[] = []
  const product = overrides.product === undefined ? {
    id: 'stock-1',
    listingId: 'listing-1',
    unit: 'kg',
    currency: 'UGX',
    stockOnHand: { toString: () => '2.500' },
    trackInventory: true,
    archived: false,
    listing: {
      id: 'listing-1',
      userId: 'merchant-1',
      type: 'OFFER',
      unit: 'kg',
      currency: 'UGX',
    },
  } : overrides.product

  const tx = {
    businessProduct: {
      findFirst: async () => product,
    },
    listingVariant: {
      count: async () => overrides.variantCount ?? 0,
    },
    listing: {
      updateMany: async (args: Record<string, unknown>) => {
        calls.push(args)
        return { count: overrides.updateCount ?? 1 }
      },
    },
  }
  return { tx, calls }
}

describe('linked stock availability transaction', () => {
  it('updates only the explicitly linked listing and exposes no stock quantity', async () => {
    const { tx, calls } = fakeTx()
    await syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1', new Date('2026-12-30T12:00:00Z'))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      where: {
        id: 'listing-1',
        userId: 'merchant-1',
        type: 'OFFER',
        unit: 'kg',
        currency: 'UGX',
      },
      data: {
        availabilityStatus: 'IN_STOCK',
        availabilityUpdatedAt: new Date('2026-12-30T12:00:00Z'),
      },
    })
  })

  it('publishes out of stock at an exact zero balance', async () => {
    const { tx, calls } = fakeTx({
      product: {
        id: 'stock-1',
        listingId: 'listing-1',
        unit: 'kg',
        currency: 'UGX',
        stockOnHand: { toString: () => '0.000' },
        trackInventory: true,
        archived: false,
        listing: { id: 'listing-1', userId: 'merchant-1', type: 'OFFER', unit: 'kg', currency: 'UGX' },
      },
    })
    await syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1')
    expect((calls[0] as { data: { availabilityStatus: string } }).data.availabilityStatus).toBe('OUT_OF_STOCK')
  })

  it('does not touch an unlinked, untracked or archived stock item', async () => {
    for (const product of [
      { id: 'stock-1', listingId: null, trackInventory: true, archived: false },
      { id: 'stock-1', listingId: 'listing-1', trackInventory: false, archived: false },
      { id: 'stock-1', listingId: 'listing-1', trackInventory: true, archived: true },
    ]) {
      const { tx, calls } = fakeTx({ product })
      await syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1')
      expect(calls).toHaveLength(0)
    }
  })

  it('rejects a linked listing that has its own variant stock', async () => {
    const { tx, calls } = fakeTx({ variantCount: 2 })
    await expect(syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1'))
      .rejects.toThrow('separate variant stock')
    expect(calls).toHaveLength(0)
  })

  it('rejects an owner, type, unit or currency mismatch', async () => {
    const incompatible = [
      { id: 'listing-1', userId: 'someone-else', type: 'OFFER', unit: 'kg', currency: 'UGX' },
      { id: 'listing-1', userId: 'merchant-1', type: 'REQUEST', unit: 'kg', currency: 'UGX' },
      { id: 'listing-1', userId: 'merchant-1', type: 'OFFER', unit: 'piece', currency: 'UGX' },
      { id: 'listing-1', userId: 'merchant-1', type: 'OFFER', unit: 'kg', currency: 'USD' },
    ]
    for (const listing of incompatible) {
      const { tx, calls } = fakeTx({
        product: {
          id: 'stock-1', listingId: 'listing-1', unit: 'kg', currency: 'UGX',
          stockOnHand: { toString: () => '1.000' }, trackInventory: true, archived: false, listing,
        },
      })
      await expect(syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1'))
        .rejects.toThrow('no longer compatible')
      expect(calls).toHaveLength(0)
    }
  })

  it('fails closed when the target listing no longer matches the update predicate', async () => {
    const { tx } = fakeTx({ updateCount: 0 })
    await expect(syncLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'stock-1'))
      .rejects.toThrow('changed during the stock update')
  })

  it('clears only the owner listing when the inventory source is removed', async () => {
    const calls: Record<string, unknown>[] = []
    const tx = {
      listing: {
        updateMany: async (args: Record<string, unknown>) => {
          calls.push(args)
          return { count: 1 }
        },
      },
    }
    await clearLinkedBusinessProductAvailability(tx as never, 'merchant-1', 'listing-1')
    expect(calls[0]).toEqual({
      where: { id: 'listing-1', userId: 'merchant-1', type: 'OFFER' },
      data: { availabilityStatus: 'UNKNOWN', availabilityUpdatedAt: null },
    })
  })
})
