'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { COUNTIES } from '@/lib/constants'

const STORAGE_KEY = 'mudaala_market_county'
const MARKET_LOCATION_EVENT = 'mudaala:market-location-change'

/**
 * A voluntarily selected browsing district. This is a coarse market preference,
 * not the visitor's home address or live device location. It stays on this
 * browser so guests can benefit without creating an account.
 */
function getMarketCountySnapshot(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved && COUNTIES.includes(saved) ? saved : ''
  } catch {
    // Private browsing/storage restrictions simply leave the market at All Uganda.
    return ''
  }
}

function subscribeToMarketLocation(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('storage', onChange)
  window.addEventListener(MARKET_LOCATION_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(MARKET_LOCATION_EVENT, onChange)
  }
}

export function useMarketLocation() {
  // A server snapshot of '' avoids a hydration mismatch; the browser preference
  // is read by the external-store snapshot after hydration without an effect.
  const county = useSyncExternalStore(subscribeToMarketLocation, getMarketCountySnapshot, () => '')

  const setCounty = useCallback((value: string) => {
    const next = COUNTIES.includes(value) ? value : ''
    try {
      if (next) localStorage.setItem(STORAGE_KEY, next)
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // If storage is unavailable, this browser preference cannot persist.
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(MARKET_LOCATION_EVENT))
  }, [])

  return { county, setCounty }
}
