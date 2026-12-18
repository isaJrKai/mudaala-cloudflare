import { describe, expect, it } from 'bun:test'
import { onlyPopulatedPublicCollections } from './public-collection-visibility.ts'

describe('public collection visibility', () => {
  it('hides collections with no active products', () => {
    expect(onlyPopulatedPublicCollections([
      { id: 'empty-a', itemCount: 0 },
      { id: 'populated', itemCount: 2 },
      { id: 'empty-b', itemCount: 0 },
    ]).map((collection) => collection.id)).toEqual(['populated'])
  })

  it('returns no public collection section when every collection is empty', () => {
    expect(onlyPopulatedPublicCollections([
      { id: 'empty-a', itemCount: 0 },
      { id: 'empty-b', itemCount: 0 },
    ])).toEqual([])
  })

  it('does not expose invalid or negative counts', () => {
    expect(onlyPopulatedPublicCollections([
      { id: 'negative', itemCount: -1 },
      { id: 'fractional', itemCount: 0.5 },
      { id: 'valid', itemCount: 1 },
    ]).map((collection) => collection.id)).toEqual(['valid'])
  })
})