const INBOX_PATH = '/#/notifications'
const SALE_CONFIRMATION_PATH = /^\/sale-confirmation\/[A-Za-z0-9_-]{40,50}$/

export function notificationActionPath(value: string | null | undefined, origin: string): string | null {
  if (!value) return null

  try {
    const base = new URL(origin)
    const target = new URL(value, base)
    if (target.origin !== base.origin) return null

    const destination = target.pathname + target.search + target.hash
    if (destination.startsWith('/#/')) return destination
    if (destination === '/admin#appeals-heading') return destination
    if (!target.search && !target.hash && SALE_CONFIRMATION_PATH.test(target.pathname)) {
      return target.pathname
    }
    return null
  } catch {
    return null
  }
}

export function notificationPushPath(value: string | null | undefined, origin: string): string {
  return notificationActionPath(value, origin) ?? INBOX_PATH
}
