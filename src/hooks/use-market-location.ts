'use client'

import { useEffect, useState } from 'react'
import { COUNTIES } from '@/lib/constants'

const STORAGE_KEY = 'mudaala_market_county'

/**
 * A voluntarily selected browsing district. This is a coarse market preference,
 * not the visitor's home address or live device location. It stays on this
 * browser so guests can benefit without creating an account.
 */
export function useMarketLocation() {
  const [county, setCountyState] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved && COUNTIES.includes(saved)) setCountyState(saved)
    } catch {
      // Private browsing/storage restrictions simply leave the market at All Uganda.
    }
    setReady(true)
  }, [])

  function setCounty(value: string) {
    const next = COUNTIES.includes(value) ? value : ''
    setCountyState(next)
    try {
      if (next) localStorage.setItem(STORAGE_KEY, next)
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // The in-memory preference still applies for this visit.
    }
  }

  return { county, setCounty, ready }
}
