type ExposureSurface = 'browse' | 'home' | 'related' | 'shop' | 'daily-drop'
type ExposureKind = 'IMPRESSION' | 'OPEN'
type ExposureEvent = { listingId: string; surface: ExposureSurface; posBucket: number; kind: ExposureKind; decisionId?: string }

const pending: ExposureEvent[] = []
const queued = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
let exitHandlersInstalled = false

function flushOnVisibilityChange() {
  if (document.visibilityState === 'hidden') flushExposureBatch()
}

function installExitFlushHandlers() {
  if (exitHandlersInstalled || typeof window === 'undefined') return
  exitHandlersInstalled = true
  window.addEventListener('pagehide', flushExposureBatch)
  document.addEventListener('visibilitychange', flushOnVisibilityChange)
}

function eventKey(event: ExposureEvent): string {
  return event.decisionId
    ? `mudaala:pulse:v2:${event.decisionId}:${event.kind}:${event.listingId}:${event.surface}:${event.posBucket}`
    : `mudaala:pulse:v1:${event.kind}:${event.listingId}:${event.surface}:${event.posBucket}`
}

function flushExposureBatch() {
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = null
  if (pending.length === 0 || typeof navigator === 'undefined') return
  const batch = pending.splice(0, 24)
  const payload = JSON.stringify({ events: batch })
  const body = new Blob([payload], { type: 'application/json' })
  const sent = typeof navigator.sendBeacon === 'function'
    && navigator.sendBeacon('/api/listings/impressions', body)
  if (!sent) {
    void fetch('/api/listings/impressions', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: payload,
    }).catch(() => undefined)
  }
  if (pending.length > 0) flushExposureBatch()
}

/** Queue a privacy-safe listing impression/open and flush a bounded batch. */
export function queueListingExposure(event: ExposureEvent): void {
  if (typeof window === 'undefined') return
  installExitFlushHandlers()
  const normalized = { ...event, posBucket: Math.max(0, Math.min(3, Math.trunc(event.posBucket))) }
  const key = eventKey(normalized)
  if (queued.has(key)) return
  try {
    if (sessionStorage.getItem(key) === '1') return
    sessionStorage.setItem(key, '1')
  } catch {
    // In-memory deduplication plus the server-side IP limit still apply.
  }
  queued.add(key)
  pending.push(normalized)
  if (pending.length >= 24) {
    flushExposureBatch()
  } else if (!flushTimer) {
    flushTimer = setTimeout(flushExposureBatch, 250)
  }
}
