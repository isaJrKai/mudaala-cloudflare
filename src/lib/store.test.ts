// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { hashToView, viewToHash } from './store'

describe('single Messages destination', () => {
  it('uses one route with the right workspace shell context', () => {
    expect(viewToHash({ name: 'messages' })).toBe('#/messages')
    expect(viewToHash({ name: 'messages', id: 'merchant' })).toBe('#/messages/merchant')
    expect(hashToView('#/messages')).toEqual({ name: 'messages', id: undefined })
    expect(hashToView('#/messages/merchant')).toEqual({ name: 'messages', id: 'merchant' })
  })

  it('keeps old enquiry links working as aliases to merchant Messages', () => {
    expect(hashToView('#/enquiries')).toEqual({ name: 'messages', id: 'merchant' })
    expect(viewToHash(hashToView('#/enquiries'))).toBe('#/messages/merchant')
  })
})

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


describe('public supplier discovery navigation', () => {
  it('keeps supplier discovery in the public Explore route with a direct deep link', () => {
    const view = { name: 'partnerships' as const, id: 'discover' }
    expect(viewToHash(view)).toBe('#/partnerships/discover')
    expect(hashToView('#/partnerships/discover')).toEqual(view)
    expect(viewToHash({ name: 'partnerships' })).toBe('#/partnerships')
  })
})
