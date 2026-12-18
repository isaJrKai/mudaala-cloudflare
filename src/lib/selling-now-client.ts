const KEY_PREFIX = 'mudaala:selling-now:active:'
const EVENT_NAME = 'mudaala:selling-now-presence-change'

export function sellingNowPresenceIsMarked(userId: string): boolean {
  try {
    return window.localStorage.getItem(KEY_PREFIX + userId) === '1'
  } catch {
    return false
  }
}

export function setSellingNowPresenceMarked(userId: string, active: boolean): void {
  try {
    if (active) window.localStorage.setItem(KEY_PREFIX + userId, '1')
    else window.localStorage.removeItem(KEY_PREFIX + userId)
  } catch {
    // The server lease still expires safely if browser storage is unavailable.
  }
  window.dispatchEvent(new Event(EVENT_NAME))
}

export const SELLING_NOW_PRESENCE_CHANGE_EVENT = EVENT_NAME
