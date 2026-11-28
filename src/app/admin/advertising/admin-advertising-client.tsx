'use client'

import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/client'
import { Providers } from '@/components/commerce/providers'

type MediaOption = { id: string; caption: string | null; canonicalUrl: string | null; ownerId: string }
type Campaign = {
  id: string
  advertiserId: string
  name: string
  status: string
  objective: string
  startsAt: string | null
  endsAt: string | null
  createdAt: string
  creatives: { id: string; status: string; headline: string | null; body: string | null; placement: string }[]
}
type Inventory = { campaigns: Campaign[]; media: MediaOption[]; advertiserId: string | null }

function AdvertisingContent() {
  const inventory = useQuery({
    queryKey: ['admin-advertising-inventory'],
    queryFn: () => apiGet<Inventory>('/api/admin/ads/campaigns'),
    retry: false,
  })
  const [name, setName] = useState('Admin test promotion')
  const [mediaId, setMediaId] = useState('')
  const [headline, setHeadline] = useState('')
  const [body, setBody] = useState('')
  const [destinationUrl, setDestinationUrl] = useState('https://mudaala.store')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inventory.data?.advertiserId) {
      setError('The designated test advertiser is not available.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await apiPost('/api/admin/ads/campaigns', {
        advertiserId: inventory.data.advertiserId,
        name,
        mediaId,
        headline: headline || undefined,
        body: body || undefined,
        destinationUrl,
        objective: 'AWARENESS',
      })
      setNotice('Campaign created as a draft. Review it below to activate the private preview.')
      setMediaId('')
      await inventory.refetch()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The campaign could not be created.')
    } finally {
      setBusy(false)
    }
  }

  async function reviewCampaign(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await apiPost('/api/admin/ads/campaigns/' + encodeURIComponent(id) + '/review', { decision })
      setNotice(decision === 'APPROVE' ? 'Campaign approved. It can now appear in the admin-only Explore right rail.' : 'Campaign rejected.')
      await inventory.refetch()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The campaign review could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f4ee] px-4 py-8 text-[#20251f] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <a href="/admin" className="text-sm text-[#47734d] hover:underline">← Back to admin</a>
        <header className="mt-6 border-b border-[#d9d2c6] pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#8a7e6b]">Private test workspace</p>
          <h1 className="mt-2 font-serif text-3xl sm:text-4xl">Sponsored placements</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6d6b62]">Create and review a test campaign. Approved placements are served only in the designated administrator’s session while private test mode is active.</p>
        </header>
        {error ? <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
        {notice ? <p role="status" className="mt-5 rounded-lg border border-[#cbd9c7] bg-[#edf3ea] px-4 py-3 text-sm text-[#315a38]">{notice}</p> : null}
        {inventory.isLoading ? <p className="mt-6 text-sm text-[#777368]">Loading campaign inventory…</p> : inventory.isError || !inventory.data ? (
          <p role="alert" className="mt-6 rounded-xl border border-[#e5ddce] bg-[#fffdf8] p-4 text-sm">Advertising inventory is unavailable. Confirm that this is the designated test administrator, then retry.</p>
        ) : (
          <>
            <section className="mt-7 rounded-2xl border border-[#ded8ce] bg-[#fffdf8] p-5 sm:p-7">
              <h2 className="font-serif text-xl">Create a test campaign</h2>
              <p className="mt-1 text-sm text-[#6d6b62]">Choose an image that has already passed media review and is published to shared discovery.</p>
              <form onSubmit={(event) => void createCampaign(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[#57564d]">Campaign name
                  <input required value={name} onChange={(event) => setName(event.target.value)} maxLength={120} className="mt-2 w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2.5 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold text-[#57564d]">Approved shop image
                  <select required value={mediaId} onChange={(event) => setMediaId(event.target.value)} className="mt-2 w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2.5 text-sm font-normal">
                    <option value="">Choose an image</option>
                    {inventory.data.media.map((item) => <option key={item.id} value={item.id}>{item.caption || item.id}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#57564d]">Headline (optional)
                  <input value={headline} onChange={(event) => setHeadline(event.target.value)} maxLength={90} className="mt-2 w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2.5 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold text-[#57564d]">Supporting text (optional)
                  <input value={body} onChange={(event) => setBody(event.target.value)} maxLength={240} className="mt-2 w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2.5 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold text-[#57564d] sm:col-span-2">HTTPS destination
                  <input required type="url" value={destinationUrl} onChange={(event) => setDestinationUrl(event.target.value)} className="mt-2 w-full rounded-lg border border-[#d8d2c8] bg-white px-3 py-2.5 text-sm font-normal" />
                </label>
                <div className="sm:col-span-2">
                  <button type="submit" disabled={busy || !inventory.data.advertiserId || inventory.data.media.length === 0} className="rounded-full bg-[#47734d] px-5 py-3 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Create draft campaign'}</button>
                  {inventory.data.media.length === 0 ? <p className="mt-2 text-xs text-[#777368]">Publish an approved shop image to shared discovery first; it will appear here.</p> : null}
                </div>
              </form>
            </section>
            <section className="mt-9">
              <h2 className="font-serif text-2xl">Campaign review</h2>
              {inventory.data.campaigns.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-[#d3ccbf] px-5 py-10 text-center text-sm text-[#777368]">No test campaigns yet.</p> : (
                <div className="mt-4 space-y-3">
                  {inventory.data.campaigns.map((campaign) => {
                    const creative = campaign.creatives[0]
                    return <article key={campaign.id} className="rounded-xl border border-[#ded8ce] bg-[#fffdf8] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div><h3 className="text-sm font-semibold">{campaign.name}</h3><p className="mt-1 text-xs text-[#777368]">{creative?.headline || 'No headline'} · {creative?.placement || 'No placement'}</p></div>
                        <span className="rounded-full border border-[#d9d2c6] px-3 py-1 text-[11px] font-semibold">{campaign.status} / {creative?.status || 'NO CREATIVE'}</span>
                      </div>
                      {campaign.status === 'DRAFT' ? <div className="mt-4 flex gap-2">
                        <button type="button" disabled={busy} onClick={() => void reviewCampaign(campaign.id, 'APPROVE')} className="rounded-full bg-[#47734d] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Approve preview</button>
                        <button type="button" disabled={busy} onClick={() => void reviewCampaign(campaign.id, 'REJECT')} className="rounded-full border border-red-200 px-4 py-2 text-xs font-semibold text-red-800 disabled:opacity-40">Reject</button>
                      </div> : null}
                    </article>
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  )
}

export default function AdminAdvertisingClientPage() {
  return <Providers><AdvertisingContent /></Providers>
}
