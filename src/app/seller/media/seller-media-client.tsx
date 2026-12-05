'use client'

import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { apiFetch } from '@/lib/client'
import { Providers } from '@/components/commerce/providers'

type MediaItem = {
  id: string
  kind: string
  canonicalUrl: string | null
  status: string
  moderationStatus: string
  visibility: string
  caption: string | null
  durationSeconds: number | null
  createdAt: string
  publishedAt: string | null
}
type MediaResponse = {
  media: MediaItem[]
  publishingEnabled: boolean
  eligible: boolean
  canPublish: boolean
  reason: string | null
}

const MAX_BYTES = 200 * 1024 * 1024
const MAX_SECONDS = 30
const ALLOWED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']

function videoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const duration = video.duration
      URL.revokeObjectURL(url)
      resolve(duration)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This video could not be read. Choose another file.'))
    }
    video.src = url
  })
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    PROCESSING: 'Processing',
    PENDING_REVIEW: 'Awaiting review',
    APPROVED: 'Approved',
    PUBLISHED: 'Published',
    REJECTED: 'Not approved',
    PROCESSING_FAILED: 'Processing failed',
  }
  return labels[status] || 'In progress'
}

function SellerMediaContent() {
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  const mediaQuery = useQuery({
    queryKey: ['my-shop-media'],
    queryFn: () => apiFetch<MediaResponse>('/api/my/media'),
    staleTime: 15_000,
    retry: 1,
  })
  const data = mediaQuery.data
  const refresh = () => mediaQuery.refetch()

  async function upload(file?: File) {
    if (!file) return
    setError('')
    setNotice('')
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Choose an MP4, WebM or QuickTime video.')
      return
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      setError('The video must be smaller than 200 MB.')
      return
    }
    setBusy(true)
    try {
      const duration = await videoDuration(file)
      if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) {
        throw new Error('Shop videos can be up to 30 seconds long.')
      }
      const session = await apiFetch<{
        uploadURL: string
        intentId: string
        expiresAt: string
      }>('/api/media/uploads', {
        method: 'POST',
        body: JSON.stringify({ file: { size: file.size, type: file.type }, caption }),
      })
      const body = new FormData()
      body.append('file', file)
      const response = await fetch(session.uploadURL, { method: 'POST', body })
      if (!response.ok) throw new Error('The video upload did not finish. Please try again.')
      setCaption('')
      setNotice('Video received. It will appear in your shop after processing and review.')
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The video could not be uploaded.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function uploadPhoto(file?: File) {
    if (!file) return
    setError('')
    setNotice('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 8 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP photo up to 8 MB.')
      return
    }
    setBusy(true)
    try {
      const session = await apiFetch<{ key: string; uploadURL: string }>('/api/media/photos', {
        method: 'POST',
        body: JSON.stringify({ file: { size: file.size, type: file.type } }),
      })
      const response = await fetch(session.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })
      if (!response.ok) throw new Error('The photo upload did not finish. Please try again.')
      await apiFetch('/api/media/photos/complete', {
        method: 'POST',
        body: JSON.stringify({ key: session.key, caption }),
      })
      setCaption('')
      setNotice('Photo received. It will appear in your shop after review.')
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The photo could not be uploaded.')
    } finally {
      setBusy(false)
      if (photoInputRef.current) photoInputRef.current.value = ''
    }
  }

  async function publish(id: string, visibility: 'SHOP_ONLY' | 'DISCOVERY') {
    setError('')
    try {
      await apiFetch('/api/my/media/' + encodeURIComponent(id) + '/publish', {
        method: 'POST',
        body: JSON.stringify({ visibility }),
      })
      await refresh()
      setNotice(visibility === 'DISCOVERY' ? 'Video published to your shop and shared discovery.' : 'Video published to your shop.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The video could not be published.')
    }
  }

  async function remove(id: string) {
    if (!window.confirm('Delete this video from your shop?')) return
    setError('')
    try {
      await apiFetch('/api/my/media/' + encodeURIComponent(id), { method: 'DELETE' })
      await refresh()
      setNotice('Video deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The video could not be deleted.')
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f4ee] px-4 py-8 text-[#20251f] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <Link href="/seller/showrooms" className="text-sm text-[#47734d] hover:underline">← Back to your showroom</Link>
        <header className="mt-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#d9d2c6] pb-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#8a7e6b]">Your shop</p>
            <h1 className="mt-2 font-serif text-3xl tracking-tight sm:text-4xl">Shop media</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#6d6b62]">A place for the moments behind your products: shop photos and short videos, separate from your catalogue.</p>
          </div>
          <span className="rounded-full border border-[#d9d2c6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#625f55]">Merchant media</span>
        </header>

        {error && <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="mt-5 rounded-lg border border-[#cbd9c7] bg-[#edf3ea] px-4 py-3 text-sm text-[#315a38]">{notice}</p>}

        <section className="mt-7 rounded-2xl border border-[#ded8ce] bg-[#fffdf8] p-5 sm:p-7">
          <div className="max-w-2xl">
            <h2 className="font-serif text-xl">Add a short shop video</h2>
            <p className="mt-2 text-sm leading-6 text-[#6d6b62]">Photos are limited to 8 MB. Videos are limited to 30 seconds and 200 MB. Everything stays private to your shop until processing and review are complete.</p>
          </div>
          {data?.canPublish ? (
            <div className="mt-5 flex flex-col gap-3 sm:max-w-xl">
              <label className="text-xs font-semibold text-[#57564d]" htmlFor="media-caption">Caption (optional)</label>
              <textarea id="media-caption" value={caption} onChange={(event) => setCaption(event.target.value.slice(0, 500))} rows={2} maxLength={500} className="w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2 text-sm outline-none focus:border-[#47734d]" placeholder="A little about this video" />
              <label className="text-xs font-semibold text-[#57564d]" htmlFor="shop-photo-upload">Add a shop photo</label>
              <input ref={photoInputRef} id="shop-photo-upload" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => void uploadPhoto(event.target.files?.[0])} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#dfa02c] file:px-4 file:py-2.5 file:font-semibold file:text-[#20251f] disabled:opacity-50" />
              <label className="text-xs font-semibold text-[#57564d]" htmlFor="shop-video-upload">Add a short shop video</label>
              <input ref={inputRef} id="shop-video-upload" type="file" accept="video/mp4,video/webm,video/quicktime" disabled={busy} onChange={(event) => void upload(event.target.files?.[0])} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#47734d] file:px-4 file:py-2.5 file:font-semibold file:text-white hover:file:bg-[#3b6241] disabled:opacity-50" />
              {busy && <p role="status" className="text-sm text-[#47734d]">Uploading your video… Keep this page open.</p>}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-[#e5ddce] bg-[#f8f4e9] p-4">
              <p className="text-sm font-semibold">Publishing is not open yet</p>
              <p className="mt-1 text-sm leading-6 text-[#6d6b62]">{data?.reason || 'Checking your shop publishing access…'}</p>
            </div>
          )}
        </section>

        <section className="mt-9">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl">Your videos</h2>
              <p className="mt-1 text-sm text-[#777368]">Only your shop's own media is listed here.</p>
            </div>
            <button type="button" onClick={() => void refresh()} className="rounded-lg border border-[#d8d2c8] bg-[#fffdf8] px-3 py-2 text-xs font-semibold hover:border-[#47734d]">Refresh</button>
          </div>
          {mediaQuery.isLoading ? <p className="mt-5 text-sm text-[#777368]">Loading shop media…</p> : mediaQuery.isError || !data ? <p className="mt-5 text-sm text-[#777368]">Your shop media could not be loaded. <button type="button" onClick={() => void refresh()} className="font-semibold text-[#47734d] underline">Try again</button></p> : data.media.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#d3ccbf] px-5 py-10 text-center text-sm text-[#777368]">Your shop media will appear here when you start publishing.</div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.media.map((item) => (
                <article key={item.id} className="rounded-xl border border-[#ded8ce] bg-[#fffdf8] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#777368]">{item.kind}</span>
                    <span className="rounded-full bg-[#f1eee7] px-2.5 py-1 text-[11px] text-[#555349]">{statusLabel(item.status)}</span>
                  </div>
                  {item.kind === 'IMAGE' && item.canonicalUrl ? <img src={item.canonicalUrl} alt={item.caption || 'Shop photo'} loading="lazy" className="mt-3 aspect-video w-full rounded-md object-cover" /> : null}
                  <p className="mt-3 line-clamp-2 min-h-10 text-sm">{item.caption || (item.kind === 'IMAGE' ? 'Shop photo' : 'Shop video')}</p>
                  <p className="mt-2 text-xs text-[#777368]">{item.durationSeconds ? item.durationSeconds + ' seconds · ' : ''}{new Date(item.createdAt).toLocaleDateString()}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {item.status === 'APPROVED' && data.canPublish && (
                      <>
                        <button type="button" onClick={() => void publish(item.id, 'SHOP_ONLY')} className="text-xs font-semibold text-[#47734d] hover:underline">Publish in shop</button>
                        <button type="button" onClick={() => void publish(item.id, 'DISCOVERY')} className="text-xs font-semibold text-[#47734d] hover:underline">Share to discovery</button>
                      </>
                    )}
                    <button type="button" onClick={() => void remove(item.id)} className="text-xs font-semibold text-[#8a3d32] hover:underline">Delete video</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}



export default function SellerMediaClientPage() {
  return <Providers><SellerMediaContent /></Providers>
}
