'use client'

import { useEffect } from 'react'
import { apiFetch, apiGet } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import {
  SELLING_NOW_HEARTBEAT_INTERVAL_MS,
} from '@/lib/selling-now'
import {
  SELLING_NOW_PRESENCE_CHANGE_EVENT,
  sellingNowPresenceIsMarked,
  setSellingNowPresenceMarked,
} from '@/lib/selling-now-client'

type OwnOffersResponse = { offers: Array<{ status: string; activeUntil: string; expiresAt: string }> }

export function SellingNowPresence() {
  const { user, isLoading } = useSession()
  const userId = user?.id

  // Register the existing push service worker for every app visitor, not only
  // people who enable push. Installed Android PWAs need an active worker to
  // receive photos through the OS share sheet.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (isLoading || !userId) return
    let disposed = false
    let timer: number | null = null
    let heartbeatInFlight = false

    const stop = () => {
      if (timer !== null) window.clearInterval(timer)
      timer = null
    }

    const pulse = () => {
      if (disposed || document.visibilityState !== 'visible' || heartbeatInFlight) return
      heartbeatInFlight = true
      void apiFetch<{ renewed: number }>('/api/selling-now/heartbeat', { method: 'POST' })
        .then((result) => {
          // An expired or ended offer must not leave a local heartbeat loop
          // running forever. Refresh the short-lived client marker only when
          // the server confirms at least one offer was renewed.
          if (result.renewed === 0) {
            setSellingNowPresenceMarked(userId, false)
            stop()
          } else {
            setSellingNowPresenceMarked(userId, true)
          }
        })
        .catch(() => undefined)
        .finally(() => { heartbeatInFlight = false })
    }

    const start = () => {
      if (timer !== null) return
      pulse()
      timer = window.setInterval(pulse, SELLING_NOW_HEARTBEAT_INTERVAL_MS)
    }

    const sync = () => {
      if (sellingNowPresenceIsMarked(userId)) start()
      else stop()
    }

    const discoverExistingOffers = async () => {
      if (sellingNowPresenceIsMarked(userId)) {
        start()
        return
      }
      try {
        const result = await apiGet<OwnOffersResponse>('/api/selling-now/mine')
        if (disposed) return
        const now = Date.now()
        const hasUnexpiredLiveOffer = result.offers.some((offer) =>
          offer.status === 'LIVE' &&
          new Date(offer.activeUntil).getTime() > now &&
          new Date(offer.expiresAt).getTime() > now,
        )
        if (hasUnexpiredLiveOffer) {
          setSellingNowPresenceMarked(userId, true)
          start()
        }
      } catch {
        // Presence is best-effort on app start. The offer lease expires safely.
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sync()
    }

    void discoverExistingOffers()
    window.addEventListener(SELLING_NOW_PRESENCE_CHANGE_EVENT, sync)
    window.addEventListener('storage', sync)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      disposed = true
      stop()
      window.removeEventListener(SELLING_NOW_PRESENCE_CHANGE_EVENT, sync)
      window.removeEventListener('storage', sync)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [isLoading, userId])

  return null
}
