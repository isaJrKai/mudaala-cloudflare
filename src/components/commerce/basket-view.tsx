'use client'

// The basket view - the upper surface where final decisions happen: paying
// each seller through the mobile-money pay sheet, and sending an in-app
// enquiry about this exact list. The quiet collecting while the buyer
// shops lives in the cart dock; this page is where the list turns into a
// decision.
//
// Honesty rules enforced here:
//   • Every line is re-checked against the public listing API; gone/expired/
//     fulfilled items are flagged before the buyer pays or sends an enquiry.
//   • The subtotal is labelled an estimate - the seller confirms.
//   • The basket lives on this phone (localStorage), and the UI says so.

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, CheckCircle2, Minus, Plus, Smartphone, Store, Trash2, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PaySheet } from '@/components/commerce/pay-sheet'
import { InAppEnquiryButton } from './in-app-enquiry-button'
import { apiGet } from '@/lib/client'
import type { ListingDetail, ShopPage } from '@/lib/client'
import { formatPrice } from '@/lib/format'
import { useAppStore } from '@/lib/store'
import { useLineStatuses, useRemoveLine } from './basket-hooks'
import {
  basketCount,
  basketSubtotal,
  isShopDone,
  markShopDone,
  removeShop,
  setLineQty,
  useBasket,
  type BasketShopInfo,
  type BasketLineInfo,
} from '@/lib/basket'
import { EmptyState } from './empty-state'
import { cn } from '@/lib/utils'
import { copy } from '@/lib/copy'

export function BasketView() {
  const { navigate } = useAppStore()
  const basket = useBasket()
  const shopIds = Object.keys(basket.lines)

  if (shopIds.length === 0) {
    return (
      <EmptyState
        title={copy.basket.emptyTitle}
        description={copy.basket.emptySub}
        action={<Button onClick={() => navigate({ name: 'browse' })}>{copy.basket.browse}</Button>}
      />
    )
  }

  // The queue at a glance: how many sellers, how many things, and (when the
  // whole basket speaks one currency) one combined estimate. The waiting
  // line is the gentle pull: sellers who have not been handled yet.
  const allLines = shopIds.flatMap((shopId) => Object.values(basket.lines[shopId]))
  const combined = basketSubtotal(allLines)
  const doneCount = shopIds.filter((shopId) => isShopDone(basket, shopId)).length
  const waiting = shopIds.length - doneCount

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{copy.basket.title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {shopIds.length > 1 ? copy.basket.viewSubMany : copy.basket.viewSubOne}
        </p>
      </div>

      <div className="rounded-lg border bg-secondary/40 px-4 py-3">
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <div>
            <p className="text-sm font-semibold tabular-nums">{shopIds.length}</p>
            <p className="text-xs text-muted-foreground">{copy.basket.statSellers}</p>
          </div>
          <div>
            <p className="text-sm font-semibold tabular-nums">{basketCount(basket)}</p>
            <p className="text-xs text-muted-foreground">{copy.basket.statItems}</p>
          </div>
          {combined ? (
            <div>
              <p className="text-sm font-semibold tabular-nums">{formatPrice(combined.amount, null, combined.currency)}</p>
              <p className="text-xs text-muted-foreground">{copy.basket.statTotal}</p>
            </div>
          ) : (
            <div className="max-w-48">
              <p className="text-xs font-medium leading-snug">{copy.basket.totalMixed}</p>
            </div>
          )}
        </div>
        <p
          className={cn(
            'mt-2.5 flex items-center gap-1.5 text-xs',
            waiting === 0 ? 'font-medium text-emerald-700' : 'text-muted-foreground',
          )}
        >
          {waiting === 0 ? <CheckCircle2 className="size-3.5 shrink-0" aria-hidden /> : null}
          {waiting === 0 ? copy.basket.waitingNone : waiting === 1 ? copy.basket.waitingOne : copy.basket.waitingMany(waiting)}
        </p>
      </div>

      {shopIds.map((shopId, i) => (
        <div
          key={shopId}
          className="animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none motion-reduce:slide-in-from-bottom-0"
          style={{ animationDuration: '300ms', animationDelay: `${Math.min(i, 3) * 40}ms`, animationFillMode: 'both' }}
        >
          <BasketShopSection shopId={shopId} shop={basket.shops[shopId]} lines={basket.lines[shopId]} />
        </div>
      ))}
    </div>
  )
}

// The qty number answers the stepper itself: a small scale pulse on every
// change, so the eye finds the number that just moved. WAAPI one-shot on a
// ref - external-system mutation, no React state, no cascading render.
function QtyNumber({ qty, title }: { qty: number; title: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prevRef = useRef<number | null>(null)
  useEffect(() => {
    const prev = prevRef.current
    prevRef.current = qty
    if (prev === null || prev === qty) return
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    ref.current?.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.25)', offset: 0.5 },
        { transform: 'scale(1)' },
      ],
      { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    )
  }, [qty])
  return (
    <span
      ref={ref}
      className="inline-block min-w-6 text-center text-sm font-semibold"
      aria-label={`Quantity of ${title}: ${qty}`}
    >
      {qty}
    </span>
  )
}

function BasketShopSection({
  shopId,
  shop,
  lines,
}: {
  shopId: string
  shop: BasketShopInfo
  lines: Record<string, BasketLineInfo>
}) {
  const { navigate } = useAppStore()
  const basket = useBasket()
  const done = isShopDone(basket, shopId)
  const removeLine = useRemoveLine()
  const [payOpen, setPayOpen] = useState(false)
  const entries = Object.entries(lines)
  const ids = entries.map(([id]) => id)
  const statuses = useLineStatuses(shopId, ids)

  // The pay sheet runs on FRESH shop data, never on the basket's snapshot:
  // a merchant code is exactly the thing a buyer should see as it is NOW.
  // Same query key the shop page uses, so one fetch warms both surfaces. If
  // the fetch fails the sheet still opens on the P2P path with the phone
  // the basket already holds - the number cannot go stale, it is the shop's
  // own line.
  const payQuery = useQuery({
    queryKey: ['shop', shopId],
    queryFn: () => apiGet<ShopPage>(`/api/shops/${shopId}`),
    enabled: payOpen,
    staleTime: 60_000,
  })

  const fresh = entries.filter(([id]) => !statuses.data || statuses.data[id] === 'ACTIVE')
  const stale = entries.filter(([id]) => statuses.data && statuses.data[id] !== 'ACTIVE')
  const sendable = statuses.isLoading ? entries : fresh
  const sendableLines = sendable.map(([, line]) => line)
  const subtotal = basketSubtotal(sendableLines)

  // The subtotal flash - Mudaala's answer to the ticker-tape cue: when the
  // number moves because the buyer edited a quantity, it flashes green for
  // "went up" and the warm red for "went down", then settles. Direction,
  // read at a glance without parsing digits. WAAPI on a ref (no re-render,
  // no state), guarded for reduced motion like every other mover here.
  const subtotalRef = useRef<HTMLSpanElement>(null)
  const prevAmountRef = useRef<number | null>(null)
  const subtotalAmount = subtotal?.amount ?? null
  useEffect(() => {
    const prev = prevAmountRef.current
    prevAmountRef.current = subtotalAmount
    if (subtotalAmount === null || prev === null || prev === subtotalAmount) return
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = subtotalRef.current
    if (!el) return
    const settle = getComputedStyle(el).color
    const flash = subtotalAmount > prev ? '#047857' : 'var(--destructive)'
    el.animate(
      [
        { color: flash, offset: 0 },
        { color: flash, offset: 0.55 },
        { color: settle, offset: 1 },
      ],
      { duration: 900, easing: 'ease-out' },
    )
  }, [subtotalAmount])

  return (
    <section className="overflow-hidden rounded-lg border bg-card" aria-label={copy.basket.shopListAria(shop.name)}>
      {/* Shop header - taps through, because buyers often want the full
          catalogue next to their list. */}
      <button
        type="button"
        onClick={() => navigate({ name: 'shop', id: shopId })}
        className="press flex w-full items-center gap-2.5 border-b px-4 py-3 text-left hover:bg-secondary/50"
        aria-label={copy.basket.openShopAria(shop.name)}
      >
        {shop.photoUrl ? (
          <img src={shop.photoUrl} alt="" className="size-9 shrink-0 rounded-full border object-cover" />
        ) : (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">
            {shop.name.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
            <Store className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> {shop.name}
          </span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums">
            {copy.basket.itemsOnList(entries.length)}
          </span>
        </span>
        {done ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
            <Check className="size-3" aria-hidden /> {copy.basket.doneChip}
          </span>
        ) : null}
      </button>

      <ul className="divide-y">
        {entries.map(([listingId, line]) => {
          const status = statuses.data?.[listingId]
          const gone = status !== undefined && status !== 'ACTIVE'
          return (
            <li key={listingId} className={cn('flex items-start gap-2 px-4 py-2.5', gone && 'bg-amber-50/60')}>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => navigate({ name: 'listing', id: listingId })}
                  className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                  aria-label={copy.basket.openLineAria(line.title)}
                >
                  {line.title}
                </button>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {line.price !== null ? formatPrice(line.price, null, line.currency) : copy.basket.priceOnAsking}
                  {line.unit ? ` · per ${line.unit}` : ''}
                </p>
                {gone ? (
                  <p className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-800">
                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                    {status === 'GONE' ? copy.basket.goneRemoved : copy.basket.goneUnavailable}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="press size-7"
                  disabled={line.qty <= 1}
                  onClick={() => setLineQty(shopId, listingId, line.qty - 1)}
                  aria-label={copy.basket.oneLessAria(line.title)}
                >
                  <Minus className="size-3.5" aria-hidden />
                </Button>
                <QtyNumber qty={line.qty} title={line.title} />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="press size-7"
                  onClick={() => setLineQty(shopId, listingId, line.qty + 1)}
                  aria-label={copy.basket.oneMoreAria(line.title)}
                >
                  <Plus className="size-3.5" aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="press size-7 text-muted-foreground hover:text-destructive"
                  onClick={() => removeLine(shopId, listingId, shop, line)}
                  aria-label={copy.basket.removeLineAria(line.title)}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </div>
            </li>
          )
        })}
      </ul>

      {/* Footer - the buyer can pay using the seller's existing methods or
          start a private Mudaala enquiry about the fresh items. */}
      <div className="space-y-2 border-t bg-secondary/40 px-4 py-3">
        {stale.length > 0 ? (
          <p className="flex items-start gap-1.5 text-xs text-amber-800">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {sendable.length === 0
              ? copy.basket.staleNoneNote
              : copy.basket.staleSomeNote(stale.length, entries.length)}
          </p>
        ) : null}

        {subtotal ? (
          <p className="text-sm tabular-nums">
            <span ref={subtotalRef} className="inline-block font-semibold">{formatPrice(subtotal.amount, null, subtotal.currency)}</span>{' '}
            <span className="text-xs text-muted-foreground">{copy.basket.estimateNote}</span>
          </p>
        ) : null}

        {sendable.length > 0 ? (
          <Button
            type="button"
            className="press h-10 w-full"
            onClick={() => setPayOpen(true)}
            aria-label={copy.pay.openAria(shop.name)}
          >
            <Smartphone className="size-4" aria-hidden /> {copy.pay.open}
          </Button>
        ) : (
          <Button className="h-10 w-full" disabled>
            <Smartphone className="size-4" aria-hidden /> {copy.basket.nothingReadyToPay}
          </Button>
        )}

        {sendable.length > 0 ? (
          <InAppEnquiryButton
            listingId={sendable[0][0]}
            shopName={shop.name}
            initialMessage={[
              `Hello ${shop.name}, I'd like to ask about these items:`,
              ...sendable.map(([, line]) => `- ${line.title} · Qty: ${line.qty}${line.unit ? ' ' + line.unit : ''}${line.price !== null ? ' · ' + formatPrice(line.price, line.unit, line.currency) + ' each' : ''}`),
              'Please confirm availability and the final amount.',
            ].join('\n')}
            label="Send enquiry in Mudaala"
            className="press h-10 w-full text-[13px]"
          />
        ) : null}


        {/* The pay sheet opens on FRESH shop data, never the basket's
            snapshot - a merchant code is exactly the thing a buyer should
            see as it is NOW. Same query key the shop page uses, so one
            fetch warms both surfaces. If the fetch fails the sheet still
            opens on the P2P path with the phone the basket already holds:
            the number cannot go stale, it is the shop's own line. */}
        {payOpen && !payQuery.isLoading ? (
          <PaySheet
            open={payOpen}
            onOpenChange={setPayOpen}
            shopName={shop.name}
            phone={payQuery.data?.shop.phone ?? shop.phone}
            merchantCode={payQuery.data?.shop.momoMerchantCode ?? null}
            network={payQuery.data?.shop.momoNetwork ?? null}
            merchantName={payQuery.data?.shop.momoMerchantName ?? null}
            estimate={subtotal}
          />
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              'press h-8 gap-1.5',
              done ? 'text-emerald-700 hover:text-emerald-800' : 'text-muted-foreground hover:text-emerald-700',
            )}
            onClick={() => markShopDone(shopId, !done)}
            aria-label={done ? copy.basket.doneUndoAria(shop.name) : copy.basket.markDoneAria(shop.name)}
          >
            {done ? <CheckCircle2 className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
            {done ? copy.basket.doneChip : copy.basket.markDone}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="press h-8 gap-1.5 text-muted-foreground hover:text-destructive"
            onClick={() => removeShop(shopId)}
          >
            <Trash2 className="size-3.5" aria-hidden /> {copy.basket.clearList}
          </Button>
        </div>
      </div>
    </section>
  )
}
