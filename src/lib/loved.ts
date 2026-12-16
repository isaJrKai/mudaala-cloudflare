// Mudaala - the buyer's shortlist.
// Guest saves stay on this device. Signed-in saves are scoped to the account
// in memory and restored from SavedProduct, so one account can never inherit
// another account's local shortlist on a shared browser.

import { useSyncExternalStore } from 'react'

export const GUEST_LOVED_SCOPE = 'guest'
export const LOVED_CAP = 40
const STORAGE_KEY = 'mudaala.loved.guest.v2'
const EMPTY: string[] = []

type ShortlistStore = { ids: string[]; listeners: Set<() => void> }
const stores = new Map<string, ShortlistStore>()

function parseGuestStored(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return EMPTY
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return EMPTY
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, LOVED_CAP)
  } catch {
    return EMPTY
  }
}

function getStore(scope: string): ShortlistStore {
  const existing = stores.get(scope)
  if (existing) return existing
  const store: ShortlistStore = {
    ids: scope === GUEST_LOVED_SCOPE && typeof window !== 'undefined' ? parseGuestStored() : EMPTY,
    listeners: new Set(),
  }
  stores.set(scope, store)
  return store
}

function commit(scope: string, next: string[]) {
  const store = getStore(scope)
  store.ids = next
  if (scope === GUEST_LOVED_SCOPE) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the shortlist still works for this visit.
    }
  }
  store.listeners.forEach((listener) => listener())
}

export function lovedScopeForUser(userId?: string | null): string {
  return userId ? `account:${userId}` : GUEST_LOVED_SCOPE
}

export function getLovedIds(scope = GUEST_LOVED_SCOPE): string[] {
  return getStore(scope).ids
}

export function useLovedIds(scope = GUEST_LOVED_SCOPE): string[] {
  return useSyncExternalStore(
    (listener) => {
      const store = getStore(scope)
      store.listeners.add(listener)
      return () => store.listeners.delete(listener)
    },
    () => getLovedIds(scope),
    () => EMPTY,
  )
}

export function isLoved(list: string[], listingId: string): boolean {
  return list.includes(listingId)
}

type LoveResult = 'loved' | 'unloved' | 'full'

export function toggleLoved(listingId: string, scope = GUEST_LOVED_SCOPE): LoveResult {
  const ids = getLovedIds(scope)
  if (ids.includes(listingId)) {
    commit(scope, ids.filter((id) => id !== listingId))
    return 'unloved'
  }
  if (ids.length >= LOVED_CAP) return 'full'
  commit(scope, [listingId, ...ids])
  return 'loved'
}

export function unlove(listingId: string, scope = GUEST_LOVED_SCOPE): void {
  const ids = getLovedIds(scope)
  if (ids.includes(listingId)) commit(scope, ids.filter((id) => id !== listingId))
}

/** Merge the account's server list into that account's isolated in-memory view. */
export function mergeLovedIds(incoming: string[], scope: string): void {
  const valid = incoming.filter((id): id is string => typeof id === 'string' && id.length > 0)
  const ids = getLovedIds(scope)
  const merged = [...new Set([...ids, ...valid])].slice(0, LOVED_CAP)
  if (merged.length !== ids.length || merged.some((id, index) => id !== ids[index])) commit(scope, merged)
}

/** Clear an account's in-memory shortlist when that account signs out. */
export function clearLovedScope(scope: string): void {
  if (scope === GUEST_LOVED_SCOPE) {
    commit(scope, EMPTY)
    return
  }
  const store = stores.get(scope)
  if (!store) return
  store.ids = EMPTY
  store.listeners.forEach((listener) => listener())
  stores.delete(scope)
}

const pendingStorageKey = (userId: string) => `mudaala.loved.pending.v2.${encodeURIComponent(userId)}`

function readPendingLovedIds(userId: string): string[] {
  try {
    const raw = window.localStorage.getItem(pendingStorageKey(userId))
    if (!raw) return EMPTY
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return EMPTY
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, LOVED_CAP)
  } catch {
    return EMPTY
  }
}

/** Move guest saves into a retry queue owned by this account before syncing. */
export function claimGuestLovedIds(userId: string): string[] {
  const key = pendingStorageKey(userId)
  const pending = readPendingLovedIds(userId)
  const guestIds = getLovedIds(GUEST_LOVED_SCOPE)
  const merged = [...new Set([...pending, ...guestIds])].slice(0, LOVED_CAP)
  try {
    window.localStorage.setItem(key, JSON.stringify(merged))
  } catch {
    // Do not migrate guest saves when their account ownership cannot be persisted safely.
    return EMPTY
  }
  const claimed = new Set(merged)
  for (const id of guestIds) {
    if (claimed.has(id)) unlove(id, GUEST_LOVED_SCOPE)
  }
  return merged
}

/** Account-scoped retry queue; another signed-in buyer cannot read these IDs. */
export function getPendingLovedIds(userId: string): string[] {
  return readPendingLovedIds(userId)
}

/** Remove a pending import only after the account API confirms the save or removal. */
export function completePendingLovedId(userId: string, listingId: string): void {
  const key = pendingStorageKey(userId)
  const remaining = readPendingLovedIds(userId).filter((id) => id !== listingId)
  try {
    if (remaining.length > 0) window.localStorage.setItem(key, JSON.stringify(remaining))
    else window.localStorage.removeItem(key)
  } catch {
    // A stale pending ID is harmless: future sync is idempotent.
  }
}

/** The old v1 key combined guest and account saves, so it cannot be migrated safely. */
export function discardLegacyLovedStorage(): void {
  try {
    window.localStorage.removeItem('mudaala.loved.v1')
  } catch {
    // Ignore storage restrictions; the app does not read the legacy key.
  }
}
