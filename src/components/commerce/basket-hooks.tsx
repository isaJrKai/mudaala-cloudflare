'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ToastAction } from '@/components/ui/toast'
import { apiGet } from '@/lib/client'
import type { ListingDetail } from '@/lib/client'
import {
  addToBasket,
  restoreLine,
  setLineQty,
  type BasketShopInfo,
  type BasketLineInfo,
  type BasketAddListing,
} from '@/lib/basket'
import { useToast } from '@/hooks/use-toast'
import { copy } from '@/lib/copy'

// Shared add handler for every surface that sells (blocks, detail page):
// one honest toast either way - never a silent no-op, never a fake success.
// Returns whether the add actually happened, so the button can show its
// "added" flash ONLY when the basket really changed.
export function useAddToBasket() {
  const { toast } = useToast()
  return (listing: BasketAddListing): boolean => {
    if (addToBasket(listing)) {
      toast({
        title: 'Added to cart',
        description: copy.basket.topBarHint,
      })
      return true
    }
    toast({
      title: 'Could not add that',
      description: copy.basket.listCapHint,
      variant: 'destructive',
    })
    return false
  }
}

// The brief "added" flash on an add button: true for ~1.2s after a REAL
// success, then back. Callers render a check (or "Added") while it is up -
// feedback the interface heard you, without stealing the toast's job.
export function useAddedFlash(): [boolean, (ok: boolean) => void] {
  const [added, setAdded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  const flash = (ok: boolean) => {
    if (!ok) return
    setAdded(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setAdded(false), 1_200)
  }
  return [added, flash]
}

// Live status per line - the public detail endpoint, one call per line.
// A basket holds at most 20 lines per shop, so this stays light. 'GONE'
// covers 404 (deleted); anything not ACTIVE is flagged as unavailable.
// Exported because the desktop basket rail runs the SAME query (same key,
// so React Query serves both surfaces from one fetch) and the honesty rule
// travels with it: nothing ships to WhatsApp without this check.
export function useLineStatuses(shopId: string, ids: string[]) {
  return useQuery({
    queryKey: ['basket-check', shopId, ids.join(',')],
    enabled: ids.length > 0,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      const entries = await Promise.all(
        ids.map(async (id) => {
          try {
            const res = await apiGet<{ listing: Pick<ListingDetail, 'status'> }>(`/api/listings/${id}`)
            return [id, res.listing.status] as const
          } catch {
            return [id, 'GONE'] as const
          }
        }),
      )
      return Object.fromEntries(entries) as Record<string, string>
    },
  })
}

// The exit for ONE item. The minus stepper changes quantity (it stops at 1
// so a mashed button never empties a list); the trash removes exactly this
// line. And because the basket exists only on this phone - there is no
// server copy to fall back on - a mis-tap on a small target must not be
// permanent: the toast hands the exact line back for a few seconds, same
// quantity, same snapshot, shop card revived if it was the last line.
// Exported because the rail panel removes lines through the same door.
export function useRemoveLine() {
  const { toast } = useToast()
  return (shopId: string, listingId: string, shop: BasketShopInfo, line: BasketLineInfo) => {
    setLineQty(shopId, listingId, 0)
    toast({
      title: copy.basket.removed(line.title),
      duration: 6_000,
      action: (
        <ToastAction
          altText={copy.basket.undoAria(line.title)}
          onClick={() => restoreLine(shopId, shop, listingId, line)}
        >
          {copy.basket.undo}
        </ToastAction>
      ),
    })
  }
}

