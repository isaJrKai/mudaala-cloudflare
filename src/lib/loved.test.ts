// Bun executes this test file in CI; Bun's ambient test types are not part of the Next.js TypeScript build.
// @ts-nocheck
import { beforeEach, describe, expect, it } from 'bun:test'
import {
  claimGuestLovedIds,
  clearLovedScope,
  completePendingLovedId,
  getLovedIds,
  getPendingLovedIds,
  LOVED_CAP,
  mergeLovedIds,
  toggleLoved,
  unlove,
} from './loved'

const values = new Map<string, string>()
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  },
})

const accountA = 'account:buyer-a'
const accountB = 'account:buyer-b'

beforeEach(() => {
  clearLovedScope('guest')
  clearLovedScope(accountA)
  clearLovedScope(accountB)
  values.clear()
})

describe('buyer saved-product scopes', () => {
  it('keeps guest and separate account shortlists isolated', () => {
    expect(toggleLoved('guest-item')).toBe('loved')
    expect(toggleLoved('a-item', accountA)).toBe('loved')
    expect(toggleLoved('b-item', accountB)).toBe('loved')
    expect(getLovedIds('guest')).toEqual(['guest-item'])
    expect(getLovedIds(accountA)).toEqual(['a-item'])
    expect(getLovedIds(accountB)).toEqual(['b-item'])
  })

  it('persists only the anonymous shortlist on this device', () => {
    toggleLoved('guest-item')
    toggleLoved('account-item', accountA)
    expect(values.get('mudaala.loved.guest.v2')).toBe('["guest-item"]')
    expect([...values.keys()].some((key) => key.includes('buyer-a'))).toBe(false)
  })

  it('merges the server response only into the matching account', () => {
    toggleLoved('a-local-item', accountA)
    mergeLovedIds(['a-server-item', 'a-server-item'], accountA)
    expect(getLovedIds(accountA)).toEqual(['a-local-item', 'a-server-item'])
    expect(getLovedIds(accountB)).toEqual([])
    expect(getLovedIds('guest')).toEqual([])
  })

  it('clears an account cache on sign-out without clearing guest saves', () => {
    toggleLoved('guest-item')
    toggleLoved('a-item', accountA)
    clearLovedScope(accountA)
    expect(getLovedIds(accountA)).toEqual([])
    expect(getLovedIds('guest')).toEqual(['guest-item'])
  })

  it('claims guest saves into a retry queue owned only by the signing-in account', () => {
    toggleLoved('guest-one')
    toggleLoved('guest-two')

    expect(claimGuestLovedIds('buyer-a')).toEqual(['guest-two', 'guest-one'])
    expect(getLovedIds('guest')).toEqual([])
    expect(getPendingLovedIds('buyer-a')).toEqual(['guest-two', 'guest-one'])
    expect(getPendingLovedIds('buyer-b')).toEqual([])
    expect(values.has('mudaala.loved.pending.v2.buyer-a')).toBe(true)

    clearLovedScope('account:buyer-a')
    expect(getPendingLovedIds('buyer-a')).toEqual(['guest-two', 'guest-one'])
  })

  it('removes only the account import confirmed by the API', () => {
    toggleLoved('guest-one')
    toggleLoved('guest-two')
    claimGuestLovedIds('buyer-a')
    completePendingLovedId('buyer-a', 'guest-two')

    expect(getPendingLovedIds('buyer-a')).toEqual(['guest-one'])
    expect(getPendingLovedIds('buyer-b')).toEqual([])
  })

  it('enforces the 40-item cap separately for each account', () => {
    for (let index = 0; index < LOVED_CAP; index += 1) {
      expect(toggleLoved(`a-${index}`, accountA)).toBe('loved')
    }
    expect(toggleLoved('a-overflow', accountA)).toBe('full')
    expect(toggleLoved('b-first', accountB)).toBe('loved')
    expect(getLovedIds(accountA)).toHaveLength(LOVED_CAP)
    expect(getLovedIds(accountB)).toEqual(['b-first'])
  })

  it('removes an item only from the selected scope', () => {
    toggleLoved('shared-product', accountA)
    toggleLoved('shared-product', accountB)
    unlove('shared-product', accountA)
    expect(getLovedIds(accountA)).toEqual([])
    expect(getLovedIds(accountB)).toEqual(['shared-product'])
  })
})
