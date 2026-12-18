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

type OwnOffersResponse = { offers: Array<{ status: string; expiresAt: string }> }

export function SellingNowPresence() {
  const { user, isLoading } = useSession()
  const userId = user?.id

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
      void apiFetch('/api/selling-now/heartbeat', { method: 'POST' })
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
        const hasUnexpiredLiveOffer = result.offers.some((offer) =>
          offer.status === 'LIVE' && new Date(offer.expiresAt).getTime() > Date.now(),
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
