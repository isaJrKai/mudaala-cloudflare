'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { apiGet, apiPost } from '@/lib/client'
import { Providers } from '@/components/commerce/providers'

type PendingMedia = {
  id: string
  ownerId: string
  kind: 'IMAGE' | 'VIDEO'
  caption: string | null
  durationSeconds: number | null
  createdAt: string
  owner: { name: string; profile: { businessName: string | null; shopCode: string | null; verified: boolean } | null }
}
type QueueResponse = { media: PendingMedia[] }
type Preview = { kind: 'IMAGE' | 'VIDEO'; previewUrl: string; expiresInSeconds: number }

function AdminMediaReviewContent() {
  const queue = useQuery({
    queryKey: ['admin-media-review'],
    queryFn: () => apiGet<QueueResponse>('/api/admin/media'),
    retry: false,
  })
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  async function preview(id: string) {
    setError('')
    try {
      const result = await apiGet<Preview>('/api/admin/media/' + encodeURIComponent(id) + '/preview')
      setPreviews((current) => ({ ...current, [id]: result }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preview could not be loaded.')
    }
  }

  async function review(id: string, decision: 'APPROVE' | 'REJECT') {
    const reason = decision === 'REJECT' ? window.prompt('Reason for rejection (optional):') : undefined
    if (decision === 'REJECT' && reason === null) return
    setBusyId(id)
    setError('')
    try {
      await apiPost('/api/admin/media/' + encodeURIComponent(id) + '/review', { decision, reason: reason || undefined })
      setPreviews((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      await queue.refetch()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Review could not be saved.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f4ee] px-4 py-8 text-[#20251f] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <Link href="/admin" className="text-sm text-[#47734d] hover:underline">← Back to admin</Link>
        <header className="mt-6 border-b border-[#d9d2c6] pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#8a7e6b]">Trust and safety</p>
          <h1 className="mt-2 font-serif text-3xl sm:text-4xl">Shop media review</h1>
          <p className="mt-2 text-sm leading-6 text-[#6d6b62]">Review each image or video before a merchant can publish it to their shop or shared discovery.</p>
        </header>
        {error ? <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
        {queue.isLoading ? <p className="mt-6 text-sm text-[#777368]">Loading review queue…</p> : queue.isError ? (
          <p role="alert" className="mt-6 rounded-lg border border-[#e5ddce] bg-[#fffdf8] p-4 text-sm">The review queue is unavailable. Confirm administrator access, then retry. <button type="button" onClick={() => void queue.refetch()} className="font-semibold text-[#47734d] underline">Retry</button></p>
        ) : queue.data?.media.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-[#d3ccbf] px-5 py-12 text-center text-sm text-[#777368]">No shop media is waiting for review.</div>
        ) : (
          <div className="mt-6 space-y-4">
            {queue.data?.media.map((item) => (
              <article key={item.id} className="grid gap-4 rounded-xl border border-[#ded8ce] bg-[#fffdf8] p-4 sm:grid-cols-[minmax(0,1fr)_220px] sm:p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#f1eee7] px-2.5 py-1 text-[11px] font-semibold">{item.kind}</span>
                    <span className="text-xs text-[#777368]">{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                  <h2 className="mt-3 font-semibold">{item.owner.profile?.businessName || item.owner.name}</h2>
                  <p className="mt-1 text-xs text-[#777368]">{item.owner.profile?.shopCode || 'Shop code unavailable'} · {item.owner.profile?.verified ? 'Verified profile flag' : 'Not verified'}</p>
                  <p className="mt-3 text-sm">{item.caption || (item.kind === 'IMAGE' ? 'Shop photo' : 'Shop video')}</p>
                  {item.durationSeconds ? <p className="mt-1 text-xs text-[#777368]">{item.durationSeconds} seconds</p> : null}
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void preview(item.id)} className="rounded-lg border border-[#d8d2c8] px-3 py-2 text-xs font-semibold hover:border-[#47734d]">Load private preview</button>
                    <button type="button" disabled={busyId === item.id} onClick={() => void review(item.id, 'APPROVE')} className="rounded-lg bg-[#47734d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button>
                    <button type="button" disabled={busyId === item.id} onClick={() => void review(item.id, 'REJECT')} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-800 disabled:opacity-50">Reject</button>
                  </div>
                </div>
                <div className="min-w-0">
                  {previews[item.id]?.kind === 'IMAGE' ? <img src={previews[item.id].previewUrl} alt={item.caption || 'Pending shop media'} className="aspect-video w-full rounded-lg bg-[#eee9df] object-contain" /> : previews[item.id]?.kind === 'VIDEO' ? <iframe src={previews[item.id].previewUrl} title={item.caption || 'Pending shop video'} className="aspect-video w-full rounded-lg bg-black" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;" allowFullScreen /> : (
                    <div className="flex aspect-video items-center justify-center rounded-lg bg-[#eee9df] text-xs text-[#777368]">Preview not loaded</div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}



export default function AdminMediaClientPage() {
  return <Providers><AdminMediaReviewContent /></Providers>
}
