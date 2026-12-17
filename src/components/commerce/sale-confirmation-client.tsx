'use client'

import { useEffect, useState } from 'react'

type SaleSummary = {
  merchantName: string
  currency: string
  soldAt: string
  total: number
  items: Array<{ productName: string; quantity: number; unit: string; lineTotal: number }>
}
type ConfirmationResponse = { status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'EXPIRED'; channel: 'TELEGRAM' | 'SMS' | 'WEB' | 'QR'; expiresAt?: string; sale: SaleSummary }

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-UG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(amount) + ' ' + currency
  }
}

export function SaleConfirmationClient({ token }: { token: string }) {
  const [data, setData] = useState<ConfirmationResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showDispute, setShowDispute] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/sale-confirmations/' + encodeURIComponent(token), { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error || 'This confirmation link is unavailable.')
        return body as ConfirmationResponse
      })
      .then((body) => { if (active) setData(body) })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : 'Could not load this confirmation.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token])

  const respond = async (action: 'CONFIRM' | 'DISPUTE') => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/sale-confirmations/' + encodeURIComponent(token), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...(action === 'DISPUTE' ? { reason: reason.trim() } : {}) }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Your response could not be saved.')
      setData((current) => current ? { ...current, status: body.status } : current)
      setShowDispute(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Your response could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto w-full max-w-xl space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold tracking-wide text-primary">MUDAALA · BUYER TRADE CHECK</p>
          <h1 className="text-2xl font-semibold tracking-tight">Did you receive this purchase?</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">The shop recorded a completed sale and is asking you to confirm what happened. Your response helps keep Mudaala’s trade records honest.</p>
        </div>
        {loading ? <div className="rounded-xl border p-5 text-sm text-muted-foreground">Loading the sale details…</div> : null}
        {error && !data ? <div role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm">{error}</div> : null}
        {data ? (
          <section className="space-y-4 rounded-xl border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="text-sm text-muted-foreground">Shop</p><p className="font-semibold">{data.sale.merchantName}</p></div>
              <div className="text-right"><p className="text-sm text-muted-foreground">Recorded total</p><p className="font-semibold tabular-nums">{money(data.sale.total, data.sale.currency)}</p></div>
            </div>
            <div className="divide-y border-y">
              {data.sale.items.map((item, index) => (
                <div key={item.productName + ':' + index} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0"><p className="font-medium">{item.productName}</p><p className="text-xs text-muted-foreground">{item.quantity} {item.unit}</p></div>
                  <p className="shrink-0 tabular-nums">{money(item.lineTotal, data.sale.currency)}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Recorded on {new Date(data.sale.soldAt).toLocaleDateString()} · This check confirms the trade, not whether a mobile-money or bank payment cleared.</p>
            {data.channel === 'QR' ? <p className="text-xs text-muted-foreground">A signed-in buyer can link this response to their Mudaala identity. An unsigned QR response is recorded as an unlinked buyer attestation.</p> : null}
            {data.status === 'PENDING' ? (
              <div className="space-y-3">
                <p className="text-sm">Have you received the goods listed above?</p>
                <button type="button" onClick={() => respond('CONFIRM')} disabled={busy} className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Saving response…' : 'Yes, I received them'}</button>
                {!showDispute ? <button type="button" onClick={() => setShowDispute(true)} disabled={busy} className="w-full rounded-lg border px-4 py-3 text-sm font-medium disabled:opacity-60">No, there is a problem</button> : (
                  <div className="space-y-2">
                    <label htmlFor="sale-confirmation-reason" className="text-sm font-medium">Tell us what went wrong</label>
                    <textarea id="sale-confirmation-reason" value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={600} rows={3} className="w-full rounded-lg border bg-background p-3 text-sm" placeholder="For example, the goods were not delivered or were different from what I ordered." />
                    <div className="flex gap-2"><button type="button" onClick={() => setShowDispute(false)} disabled={busy} className="flex-1 rounded-lg border px-3 py-2 text-sm">Cancel</button><button type="button" onClick={() => respond('DISPUTE')} disabled={busy || reason.trim().length < 10} className="flex-1 rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-60">Send report</button></div>
                  </div>
                )}
              </div>
            ) : data.status === 'CONFIRMED' ? (
              <div role="status" className="rounded-lg border p-4 text-sm"><p className="font-semibold">Thank you. Your confirmation was recorded.</p><p className="mt-1 text-muted-foreground">You confirmed receiving these goods. Mudaala has not independently verified the payment.</p></div>
            ) : data.status === 'DISPUTED' ? (
              <div role="status" className="rounded-lg border border-destructive/40 p-4 text-sm"><p className="font-semibold">Your report has been sent to the shop.</p><p className="mt-1 text-muted-foreground">The trade is marked as disputed and any linked partner reward is on hold.</p></div>
            ) : (
              <div role="status" className="rounded-lg border p-4 text-sm"><p className="font-semibold">This link has expired.</p><p className="mt-1 text-muted-foreground">Ask the shop to send a new buyer confirmation request.</p></div>
            )}
          </section>
        ) : null}
        {error && data ? <div role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{error}</div> : null}
        <p className="text-center text-xs text-muted-foreground">Mudaala records buyer responses. It does not hold your payment or decide disputes automatically.</p>
      </div>
    </main>
  )
}
