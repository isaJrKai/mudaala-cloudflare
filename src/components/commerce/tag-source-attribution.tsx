'use client'

import { useEffect } from 'react'

// Carry a validated tag visit from the public product page into the existing
// in-app enquiry flow. This is a short-lived, tab-local hint, never identity.
export function TagSourceAttribution({ listingId, tagCode }: { listingId: string; tagCode: string }) {
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        `mudaala:tag-source:${listingId}`,
        JSON.stringify({ tagCode, expiresAt: Date.now() + 60 * 60 * 1000 }),
      )
    } catch {
      // Private browsing/storage restrictions must never block product browsing.
    }
  }, [listingId, tagCode])

  return null
}
