const KEY_PREFIX = 'mudaala:selling-now:active:'
const EVENT_NAME = 'mudaala:selling-now-presence-change'
const MARKER_MAX_AGE_MS = 90_000

export function sellingNowPresenceIsMarked(userId: string): boolean {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + userId)
    if (!raw) return false
    const markedAt = Number(raw)
    if (!Number.isFinite(markedAt) || Date.now() - markedAt > MARKER_MAX_AGE_MS || markedAt > Date.now()) {
      window.localStorage.removeItem(KEY_PREFIX + userId)
      return false
    }
    return true
  } catch {
    return false
  }
}

export function setSellingNowPresenceMarked(userId: string, active: boolean): void {
  try {
    if (active) window.localStorage.setItem(KEY_PREFIX + userId, String(Date.now()))
    else window.localStorage.removeItem(KEY_PREFIX + userId)
  } catch {
    // The server lease still expires safely if browser storage is unavailable.
  }
  window.dispatchEvent(new Event(EVENT_NAME))
}

export const SELLING_NOW_PRESENCE_CHANGE_EVENT = EVENT_NAME
