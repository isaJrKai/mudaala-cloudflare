import { describe, expect, it } from 'bun:test'
import { decodeCursor, encodeCursor } from './pagination'

describe('keyset pagination cursors', () => {
  it('round-trips deterministic key parts', () => {
    const parts = ['2026-11-23T00:00:00.000Z', 'sale_123', 'id:456']
    expect(decodeCursor(encodeCursor(parts), 3)).toEqual(parts)
  })

  it('rejects malformed or incorrectly shaped cursors', () => {
    expect(decodeCursor('not-a-valid-cursor!', 2)).toBeNull()
    expect(decodeCursor(encodeCursor(['one']), 2)).toBeNull()
    expect(decodeCursor(encodeCursor(['', 'two']), 2)).toBeNull()
  })
})
