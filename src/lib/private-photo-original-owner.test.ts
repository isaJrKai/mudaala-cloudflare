import { describe, expect, it } from 'bun:test'
import { isPrivatePhotoOriginalOwnedBy } from './private-photo-original-owner'

describe('private seller photo ownership', () => {
  it('accepts a private original bound to the authenticated owner', () => {
    expect(isPrivatePhotoOriginalOwnedBy({ mudaalaownerid: 'seller_123' }, 'seller_123')).toBe(true)
  })

  it('rejects a different owner even when the public photo ID is known', () => {
    expect(isPrivatePhotoOriginalOwnedBy({ mudaalaownerid: 'seller_123' }, 'seller_456')).toBe(false)
  })

  it('rejects missing, empty, or absent metadata', () => {
    expect(isPrivatePhotoOriginalOwnedBy(undefined, 'seller_123')).toBe(false)
    expect(isPrivatePhotoOriginalOwnedBy({}, 'seller_123')).toBe(false)
    expect(isPrivatePhotoOriginalOwnedBy({ mudaalaownerid: '' }, 'seller_123')).toBe(false)
    expect(isPrivatePhotoOriginalOwnedBy({ mudaalaownerid: 'seller_123' }, '')).toBe(false)
  })
})
