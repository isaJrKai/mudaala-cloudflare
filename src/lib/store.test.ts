// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { hashToView, viewToHash } from './store'

describe('request prefill navigation', () => {
  it('round-trips a request title through an encoded publish hash', () => {
    const view = { name: 'publish' as const, id: 'request:amatooke & sweet potatoes' }
    const hash = viewToHash(view)
    expect(hash).toBe('#/publish/request%3Aamatooke%20%26%20sweet%20potatoes')
    expect(hashToView(hash)).toEqual(view)
  })

  it('keeps the ordinary publish route unchanged', () => {
    expect(viewToHash({ name: 'publish' })).toBe('#/publish')
    expect(hashToView('#/publish')).toEqual({ name: 'publish', id: undefined })
  })
})
