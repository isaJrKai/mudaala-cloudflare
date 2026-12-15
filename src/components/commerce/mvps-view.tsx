'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'react-qr-code'
import { Megaphone, Package, Store, Copy } from 'lucide-react'
import { apiGet, apiPost, apiPatch, type Listing } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { MVP_PROGRAMME_TERMS_VERSION } from '@/lib/mvp-policy'
import { quantityStepForUnit } from '@/lib/quantity-policy'

type Opportunity = {
  id: string
  commissionType: 'PERCENT' | 'FIXED_PER_UNIT'
  commissionValue: number
  currency: string
  applicationMode: 'OPEN' | 'APPROVAL'
  attributionWindowDays: number
  termsText: string
  listing: { id: string; title: string; description: string; price: number | null; currency: string; category: string; county: string; area: string | null }
  merchantName: string
  existingPartnership: { id: string; status: string } | null
}
type Conversion = {
  id: string; quantity: number; productSubtotal: number; commissionAmount: number; currency: string
  status: string; confirmedAt: string; clearedAt: string | null; paidAt: string | null
  paymentChannel: string | null; paymentReference: string | null; statusReason: string | null
  sale: { id: string; status: string; buyerConfirmedAt: string | null; buyerConfirmationChannel: string | null } | null
}
type Partnership = {
  id: string; status: string; acceptedCommissionType: string; acceptedCommissionValue: number
  acceptedCurrency: string; acceptedTermsText: string
  referral: { url: string; code: string; clickCount: number; lastClickedAt: string | null } | null
  offer: { id: string; status: string; listing: { id: string; title: string; price: number | null; currency: string; status: string }; merchantName: string }
  conversions: Conversion[]
}
type MerchantOffer = {
  id: string; commissionType: string; commissionValue: number; currency: string; status: string; applicationMode: string
  listing: { id: string; title: string; price: number | null; currency: string; status: string }
  partnerships: Array<{ id: string; status: string; acceptedTermsText: string; mvp: { id: string; name: string }; referral: { code: string; clickCount: number } | null }>
  _count: { conversions: number }
}
type MerchantConversion = Conversion & { mvp: { id: string; name: string }; listing: { id: string; title: string } }
type SaleEnquiry = { id: string; status: string; role: string; listing: { id: string; title: string; unit: string | null }; lastMessageAt: string }

const money = (value: number, currency = 'UGX') => new Intl.NumberFormat('en-UG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
const commissionLabel = (type: string, value: number, currency: string) =>
  type === 'PERCENT' ? value + '% for each completed sale' : money(value, currency) + ' for each item sold'
const statusLabel: Record<string, string> = {
  PENDING: 'Waiting for the shop', APPROVED: 'You can start sharing', REJECTED: 'Not accepted',
  PAUSED: 'Paused', REVOKED: 'Ended', CLEARED: 'Ready to be paid', PAID: 'Paid by the shop',
  DISPUTED: 'Being reviewed', REVERSED: 'Cancelled',
}

export function MvpsView() {
  const { user, isLoading } = useSession()
  const { setAuthOpen, navigate } = useAppStore()
  const queryClient = useQueryClient()
  const [listingId, setListingId] = useState('')
  const [acceptedProgrammeTermsVersion, setAcceptedProgrammeTermsVersion] = useState('')
  const [acceptedOfferTerms, setAcceptedOfferTerms] = useState<Record<string, string>>({})
  const [commissionType, setCommissionType] = useState<'PERCENT' | 'FIXED_PER_UNIT'>('PERCENT')
  const [commissionValue, setCommissionValue] = useState('8')
  const [applicationMode, setApplicationMode] = useState<'OPEN' | 'APPROVAL'>('APPROVAL')
  const [termsText, setTermsText] = useState('')
  const [referralCode, setReferralCode] = useState('')
  const [saleEnquiryId, setSaleEnquiryId] = useState('')
  const [saleQuantity, setSaleQuantity] = useState('1')
  const [saleSubtotal, setSaleSubtotal] = useState('')
  const [orderReference, setOrderReference] = useState('')
  const [paymentConversionId, setPaymentConversionId] = useState('')
  const [paymentChannel, setPaymentChannel] = useState('MOBILE_MONEY')
  const [paymentReference, setPaymentReference] = useState('')
  const [feedback, setFeedback] = useState('')
  const [working, setWorking] = useState('')

  const opportunitiesQuery = useQuery({
    queryKey: ['mvp-opportunities'], enabled: Boolean(user),
    queryFn: () => apiGet<{ offers: Opportunity[] }>('/api/mvp/offers'), retry: false,
  })
  const saleEnquiriesQuery = useQuery({
    queryKey: ['mvp-sale-enquiries'], enabled: Boolean(user),
    queryFn: () => apiGet<{ enquiries: SaleEnquiry[] }>('/api/enquiries'), retry: false,
  })
  const partnershipsQuery = useQuery({
    queryKey: ['mvp-partnerships'], enabled: Boolean(user),
    queryFn: () => apiGet<{ partnerships: Partnership[] }>('/api/mvp/me'), retry: false,
  })
  // Merchant-only endpoints may return 403 for a shopper-only account. That
  // account can still join the network as an MVP.
  const listingsQuery = useQuery({
    queryKey: ['my-listings'], enabled: Boolean(user),
    queryFn: () => apiGet<{ listings: Listing[] }>('/api/my/listings'), retry: false,
  })
  const merchantOffersQuery = useQuery({
    queryKey: ['my-mvp-offers'], enabled: Boolean(user),
    queryFn: () => apiGet<{ offers: MerchantOffer[] }>('/api/my/affiliate-offers'), retry: false,
  })
  const merchantConversionsQuery = useQuery({
    queryKey: ['my-mvp-conversions'], enabled: Boolean(user) && !merchantOffersQuery.isError,
    queryFn: () => apiGet<{ conversions: MerchantConversion[] }>('/api/my/affiliate-conversions'), retry: false,
  })

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['mvp-opportunities'] }),
      queryClient.invalidateQueries({ queryKey: ['mvp-partnerships'] }),
      queryClient.invalidateQueries({ queryKey: ['my-mvp-offers'] }),
      queryClient.invalidateQueries({ queryKey: ['my-mvp-conversions'] }),
      queryClient.invalidateQueries({ queryKey: ['my-listings'] }),
    ])
  }
  const apply = useMutation({
    mutationFn: (id: string) => {
      const offer = opportunitiesQuery.data?.offers.find((item) => item.id === id)
      if (!offer) throw new Error('This offer is no longer available. Refresh the page and try again.')
      if (acceptedProgrammeTermsVersion !== MVP_PROGRAMME_TERMS_VERSION || acceptedOfferTerms[id] !== offer.termsText) {
        throw new Error('Please review and accept the current programme and shop conditions before continuing.')
      }
      return apiPost<{ message?: string }>('/api/mvp/offers/' + encodeURIComponent(id) + '/apply', {
        acceptProgrammeTerms: true, acceptOfferTerms: true,
        offerTermsText: offer.termsText, programmeTermsVersion: MVP_PROGRAMME_TERMS_VERSION,
      })
    },
    onMutate: (id) => setWorking(id),
    onSuccess: async (result) => { setFeedback(result.message || 'Your request has been sent.'); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
    onSettled: () => setWorking(''),
  })
  const createOffer = useMutation({
    mutationFn: () => apiPost('/api/my/affiliate-offers', {
      listingId, commissionType, commissionValue: Number(commissionValue),
      applicationMode, attributionWindowDays: 14, termsText: termsText.trim(),
    }),
    onSuccess: async () => { setFeedback('Your offer is open. People can now ask to become an MVP for this product.'); setListingId(''); setTermsText(''); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })
  const decidePartner = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'REJECT' | 'REVOKE' }) =>
      apiPatch('/api/my/affiliate-partnerships/' + encodeURIComponent(id), { decision }),
    onSuccess: async () => { setFeedback('Partner request updated.'); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })
  const updateOffer = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'PAUSED' | 'ENDED' }) =>
      apiPatch('/api/my/affiliate-offers/' + encodeURIComponent(id), { status }),
    onSuccess: async () => { setFeedback('Offer updated.'); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })
  const recordSale = useMutation({
    mutationFn: () => apiPost('/api/my/affiliate-conversions', {
      referralCode: referralCode.trim(), enquiryId: saleEnquiryId, quantity: Number(saleQuantity), productSubtotal: Number(saleSubtotal),
      merchantOrderReference: orderReference.trim() || null, idempotencyKey: crypto.randomUUID(), confirmGenuineSale: true,
    }),
    onSuccess: async () => { setFeedback('Referral sale recorded. Link the same customer enquiry to its sales-ledger entry so the buyer can confirm the trade.'); setReferralCode(''); setSaleEnquiryId(''); setSaleQuantity('1'); setSaleSubtotal(''); setOrderReference(''); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })
  const updateConversion = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiPatch('/api/my/affiliate-conversions/' + encodeURIComponent(id), body),
    onSuccess: async () => { setFeedback('Reward status updated.'); setPaymentConversionId(''); setPaymentReference(''); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })
  const dispute = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiPost('/api/mvp/conversions/' + encodeURIComponent(id) + '/dispute', { reason }),
    onSuccess: async () => { setFeedback('Your question has been sent to the shop.'); await refresh() },
    onError: (error: Error) => setFeedback(error.message),
  })

  const myPartnerships = partnershipsQuery.data?.partnerships ?? []
  const conversions = myPartnerships.flatMap((partnership) => partnership.conversions)
  const totals = useMemo(() => conversions.reduce((sum, item) => {
    if (item.status === 'PENDING' || item.status === 'DISPUTED') sum.waiting += item.commissionAmount
    if (item.status === 'CLEARED') sum.ready += item.commissionAmount
    if (item.status === 'PAID') sum.paid += item.commissionAmount
    return sum
  }, { waiting: 0, ready: 0, paid: 0 }), [conversions])
  const eligibleListings = (listingsQuery.data?.listings ?? []).filter((item) =>
    item.type === 'OFFER' && item.status === 'ACTIVE' && item.availabilityStatus !== 'OUT_OF_STOCK' && new Date(item.expiresAt) > new Date()
  )
  const merchantOffers = merchantOffersQuery.data?.offers ?? []
  const selectedSaleEnquiry = saleEnquiriesQuery.data?.enquiries.find((item) => item.id === saleEnquiryId)
  const saleQuantityStep = quantityStepForUnit(selectedSaleEnquiry?.listing.unit ?? null)
  const merchantConversions = merchantConversionsQuery.data?.conversions ?? []

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-9 w-56"/><Skeleton className="h-36"/><Skeleton className="h-36"/></div>
  if (!user) return <div className="mx-auto max-w-lg rounded-xl border bg-card p-6 text-center"><h1 className="text-xl font-semibold">Become a Most Valuable Partner</h1><p className="mt-2 text-sm text-muted-foreground">Share products from Mudaala shops and earn a reward when a customer buys. You do not need to own stock or open a shop.</p><Button className="mt-4" onClick={() => setAuthOpen(true)}>Sign in or create account</Button></div>

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="border-b border-border/70 pb-4">
        <button type="button" onClick={() => navigate({ name: 'browse' })} className="mb-3 text-sm text-muted-foreground hover:text-foreground">Back to Explore</button>
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Megaphone className="size-5" aria-hidden /></span>
          <div><p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">Mudaala partner network</p><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Become an MVP</h1><p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">MVP means Most Valuable Partner. Recommend products from Mudaala shops and earn a reward on genuine completed sales. No stock purchase or joining fee.</p></div>
        </div>
      </header>

      {feedback ? <div role="status" className="rounded-lg border border-border bg-card px-3 py-2 text-sm">{feedback}<button type="button" className="ml-2 text-muted-foreground underline" onClick={() => setFeedback('')}>Dismiss</button></div> : null}

      <section className="space-y-3" aria-labelledby="mvp-earnings-title">
        <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 id="mvp-earnings-title" className="text-lg font-semibold">Your partner activity</h2><p className="text-sm text-muted-foreground">See the referrals and rewards shops have recorded for you.</p></div><Button variant="outline" size="sm" onClick={() => void refresh()}>Refresh</Button></div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Waiting for the shop</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(totals.waiting)}</p></div>
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Ready to be paid</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(totals.ready)}</p></div>
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Recorded as paid</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(totals.paid)}</p></div>
        </div>
        {partnershipsQuery.isLoading ? <Skeleton className="h-24"/> : null}
        {partnershipsQuery.isError ? <p className="text-sm text-destructive">Your partner activity could not be loaded. Refresh to try again.</p> : null}
        {myPartnerships.length === 0 && !partnershipsQuery.isLoading ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">You have not joined a shop as an MVP yet. Explore the opportunities below to get started.</p> : null}
        <div className="space-y-3">
          {myPartnerships.map((partnership) => (
            <article key={partnership.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold">{partnership.offer.listing.title}</h3><p className="mt-0.5 text-sm text-muted-foreground">{partnership.offer.merchantName} · {commissionLabel(partnership.acceptedCommissionType, partnership.acceptedCommissionValue, partnership.acceptedCurrency)}</p></div><span className="rounded-full border px-2.5 py-1 text-xs">{statusLabel[partnership.status] || partnership.status}</span></div>
              {partnership.referral ? (
                <div className="mt-3 flex flex-col gap-3 rounded-lg bg-secondary/45 p-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3"><div className="rounded-md bg-white p-2"><QRCode value={partnership.referral.url} size={92}/></div><div className="min-w-0"><p className="text-sm font-medium">Your product link</p><p className="mt-1 break-all text-xs text-muted-foreground">{partnership.referral.url}</p><p className="mt-1 text-xs text-muted-foreground">{partnership.referral.clickCount.toLocaleString()} recorded visits · not confirmed buyers</p></div></div>
                  <div className="flex gap-2 sm:ml-auto">
                    <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(partnership.referral!.url).then(() => setFeedback('Your link has been copied.')).catch(() => setFeedback('Copy was not available. You can select the link above.')) }}><Copy className="mr-2 size-4" aria-hidden/>Copy link</Button>
                    <a href={'https://wa.me/?text=' + encodeURIComponent('Have a look at ' + partnership.offer.listing.title + ' on Mudaala: ' + partnership.referral.url)} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center justify-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-accent">WhatsApp</a>
                  </div>
                </div>
              ) : null}
              {partnership.conversions.length ? <div className="mt-3 divide-y">{partnership.conversions.map((conversion) => (
                <div key={conversion.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div><p className="font-medium">{money(conversion.commissionAmount, conversion.currency)}</p><p className="text-xs text-muted-foreground">{new Date(conversion.confirmedAt).toLocaleDateString()} · {statusLabel[conversion.status] || conversion.status}</p><p className="text-xs text-muted-foreground">{!conversion.sale ? 'Shop-reported · waiting for a linked sales-ledger record' : conversion.sale.buyerConfirmedAt ? 'Buyer confirmed this trade' : 'Waiting for buyer confirmation'}</p></div>
                  {['PENDING','CLEARED','PAID'].includes(conversion.status) ? <Button size="sm" variant="outline" onClick={() => { const reason = window.prompt(conversion.status === 'PAID' ? 'Tell the shop what is wrong with the recorded payment.' : 'Tell the shop what you need help with.'); if (reason && reason.trim().length >= 10) dispute.mutate({ id: conversion.id, reason: reason.trim() }) }}>{conversion.status === 'PAID' ? 'Question payment' : 'Ask about reward'}</Button> : null}
                  {conversion.paymentReference ? <p className="w-full text-xs text-muted-foreground">Payment reference: {conversion.paymentReference} · recorded by the shop</p> : null}
                  {conversion.statusReason ? <p className="w-full text-xs text-muted-foreground">{conversion.statusReason}</p> : null}
                </div>
              ))}</div> : null}
            </article>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="mvp-opportunities-title">
        <div><h2 id="mvp-opportunities-title" className="text-lg font-semibold">Products you can recommend</h2><p className="text-sm text-muted-foreground">Choose products you know and can explain. Each shop sets its own reward and terms.</p></div>
        <div className="rounded-lg border bg-card p-3">
          <label className="flex items-start gap-2 text-sm leading-relaxed">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={acceptedProgrammeTermsVersion === MVP_PROGRAMME_TERMS_VERSION} onChange={(event) => setAcceptedProgrammeTermsVersion(event.target.checked ? MVP_PROGRAMME_TERMS_VERSION : '')} />
            <span>I have read and agree to the <a href="/mvp-terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Mudaala Most Valuable Partner Programme Terms</a>. My acceptance and the terms version will be recorded.</span>
          </label>
        </div>
        {opportunitiesQuery.isLoading ? <Skeleton className="h-32"/> : null}
        {opportunitiesQuery.isError ? <p className="rounded-lg border p-3 text-sm text-muted-foreground">We could not load opportunities. Refresh the page to try again.</p> : null}
        {!opportunitiesQuery.isLoading && !opportunitiesQuery.isError && (opportunitiesQuery.data?.offers.length ?? 0) === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">There are no open opportunities right now. Check again later.</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          {(opportunitiesQuery.data?.offers ?? []).map((offer) => (
            <article key={offer.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-muted-foreground">{offer.merchantName} · {offer.listing.area || offer.listing.county}</p><h3 className="mt-1 font-semibold">{offer.listing.title}</h3><p className="mt-1 text-sm font-semibold text-primary">{commissionLabel(offer.commissionType, offer.commissionValue, offer.currency)}</p></div><Package className="size-5 shrink-0 text-muted-foreground" aria-hidden/></div>
              {offer.termsText ? <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{offer.termsText}</p> : null}
              <p className="mt-2 text-xs text-muted-foreground">{offer.applicationMode === 'OPEN' ? 'Join now' : 'The shop reviews requests'} · {offer.attributionWindowDays}-day referral window</p>
              {offer.existingPartnership ? <p className="mt-3 rounded-md bg-secondary px-3 py-2 text-sm">{statusLabel[offer.existingPartnership.status] || offer.existingPartnership.status}</p> : <div className="mt-3 space-y-2"><label className="flex items-start gap-2 text-xs leading-relaxed"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={acceptedOfferTerms[offer.id] === offer.termsText} onChange={(event) => setAcceptedOfferTerms((current) => { const next = { ...current }; if (event.target.checked) next[offer.id] = offer.termsText; else delete next[offer.id]; return next })} /><span>I have read and accept this shop's conditions for this product.</span></label><Button className="w-full" size="sm" disabled={apply.isPending || acceptedProgrammeTermsVersion !== MVP_PROGRAMME_TERMS_VERSION || acceptedOfferTerms[offer.id] !== offer.termsText} onClick={() => apply.mutate(offer.id)}>{working === offer.id ? 'Sending…' : offer.applicationMode === 'OPEN' ? 'Become an MVP' : 'Ask to become an MVP'}</Button></div>}
            </article>
          ))}
        </div>
      </section>

      <details className="group rounded-xl border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"><span><span className="block text-sm font-semibold">Shop-owner tools</span><span className="mt-0.5 block text-xs text-muted-foreground">Create reward offers, manage partners and record completed sales</span></span><span className="shrink-0 text-xs font-medium text-primary group-open:hidden">Show tools</span><span className="hidden shrink-0 text-xs font-medium text-primary group-open:inline">Hide tools</span></summary>
        <section className="space-y-3 border-t p-4" aria-labelledby="mvp-merchant-title">
        <div className="flex items-start gap-3"><Store className="mt-0.5 size-5 text-primary" aria-hidden/><div><h2 id="mvp-merchant-title" className="font-semibold">For shop owners</h2><p className="text-sm text-muted-foreground">Invite people to recommend your products. You keep your stock, set the reward and fulfil every sale.</p></div></div>
        {listingsQuery.isError || merchantOffersQuery.isError ? <div className="rounded-lg bg-secondary/45 p-3"><p className="text-sm">To invite MVP partners, first open your shop and add an active product.</p><Button className="mt-2" size="sm" variant="outline" onClick={() => navigate({ name: 'business' })}>Open My Business</Button></div> : null}
        {!listingsQuery.isError && !merchantOffersQuery.isError && eligibleListings.length === 0 && !listingsQuery.isLoading ? <div className="rounded-lg bg-secondary/45 p-3"><p className="text-sm">Add an active product to offer a reward to MVP partners.</p><Button className="mt-2" size="sm" variant="outline" onClick={() => navigate({ name: 'publish' })}>Add a product</Button></div> : null}
        {eligibleListings.length > 0 && !merchantOffersQuery.isError ? (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="mvp-listing">Product to promote</Label><select id="mvp-listing" value={listingId} onChange={(event) => setListingId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Choose a product</option>{eligibleListings.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></div>
              <div className="space-y-1"><Label htmlFor="mvp-reward-type">Reward type</Label><select id="mvp-reward-type" value={commissionType} onChange={(event) => setCommissionType(event.target.value as 'PERCENT' | 'FIXED_PER_UNIT')} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="PERCENT">Percentage of the product price</option><option value="FIXED_PER_UNIT">Fixed amount per item</option></select></div>
              <div className="space-y-1"><Label htmlFor="mvp-reward-value">{commissionType === 'PERCENT' ? 'Reward percentage' : 'Reward for each item (UGX)'}</Label><Input id="mvp-reward-value" type="number" inputMode={commissionType === 'PERCENT' ? 'decimal' : 'numeric'} min={commissionType === 'PERCENT' ? '0.01' : '1'} max={commissionType === 'PERCENT' ? 50 : 100000000} step={commissionType === 'PERCENT' ? '0.01' : '1'} value={commissionValue} onChange={(event) => setCommissionValue(event.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="mvp-approval">Who can join?</Label><select id="mvp-approval" value={applicationMode} onChange={(event) => setApplicationMode(event.target.value as 'OPEN' | 'APPROVAL')} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="APPROVAL">I approve each request</option><option value="OPEN">People can join straight away</option></select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="mvp-terms">Shop-specific reward conditions (required)</Label><textarea id="mvp-terms" maxLength={1200} rows={3} value={termsText} onChange={(event) => setTermsText(event.target.value)} placeholder="State when a sale qualifies, how returns are handled and when you pay the reward." className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" /><p className="text-xs text-muted-foreground">Be specific about fulfilment, cancellations or returns, when the reward is cleared and payment timing. MVPs must see these conditions before joining.</p></div>
            <Button disabled={!listingId || !commissionValue || Number(commissionValue) <= 0 || termsText.trim().length < 40 || createOffer.isPending} onClick={() => createOffer.mutate()}>{createOffer.isPending ? 'Publishing…' : 'Publish MVP offer'}</Button>
          </div>
        ) : null}
        {merchantOffers.map((offer) => (
          <article key={offer.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{offer.listing.title}</p><p className="text-xs text-muted-foreground">{commissionLabel(offer.commissionType, offer.commissionValue, offer.currency)} · {offer._count.conversions} sale records</p></div><span className="rounded-full border px-2 py-1 text-xs">{offer.status}</span></div>
            <div className="mt-2 flex flex-wrap gap-2">
              {offer.status !== 'ENDED' ? <Button size="sm" variant="outline" onClick={() => updateOffer.mutate({ id: offer.id, status: offer.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' })}>{offer.status === 'ACTIVE' ? 'Pause offer' : 'Reopen offer'}</Button> : <span className="text-xs text-muted-foreground">This offer has ended. Create a new one to invite more partners.</span>}
            </div>
            {offer.partnerships.filter((item) => item.status !== 'REJECTED').map((partner) => (
              <div key={partner.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
                <div><p className="font-medium">{partner.mvp.name}</p><p className="text-xs text-muted-foreground">{statusLabel[partner.status] || partner.status}{partner.referral ? ' · ' + partner.referral.clickCount + ' visits' : ''}</p><p className="mt-1 max-w-xl text-xs text-muted-foreground">Accepted conditions: {partner.acceptedTermsText}</p>{partner.referral ? <p className="break-all text-xs text-muted-foreground">mudaala.store/r/{partner.referral.code}</p> : null}</div>
                {partner.status === 'PENDING' ? <div className="flex gap-2"><Button size="sm" onClick={() => decidePartner.mutate({ id: partner.id, decision: 'APPROVE' })}>Approve</Button><Button size="sm" variant="outline" onClick={() => decidePartner.mutate({ id: partner.id, decision: 'REJECT' })}>Decline</Button></div> : null}
                {['APPROVED','PAUSED'].includes(partner.status) ? <Button size="sm" variant="outline" onClick={() => { if (window.confirm('End this MVP partnership? New product referrals from this partner will stop. Existing reward records stay available.')) decidePartner.mutate({ id: partner.id, decision: 'REVOKE' }) }}>End partnership</Button> : null}
              </div>
            ))}
          </article>
        ))}
      </section>

      {!merchantOffersQuery.isError && merchantOffers.length > 0 ? (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div><h2 className="font-semibold">Record a sale from an MVP</h2><p className="text-sm text-muted-foreground">Record the referral reward here, then record the exact completed transaction in Products, stock and sales using the same enquiry. The reward cannot be cleared until that linked buyer confirms receipt.</p></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="mvp-sale-enquiry">Customer enquiry</Label><select id="mvp-sale-enquiry" value={saleEnquiryId} onChange={(event) => { setSaleEnquiryId(event.target.value); setSaleQuantity('1') }} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Choose the original enquiry…</option>{(saleEnquiriesQuery.data?.enquiries ?? []).filter((item) => item.role === 'MERCHANT').map((item) => <option key={item.id} value={item.id}>{item.listing.title} · {new Date(item.lastMessageAt).toLocaleDateString()}</option>)}</select><p className="text-xs text-muted-foreground">This must be the enquiry that came through the partner referral link.</p></div>
            <div className="space-y-1"><Label htmlFor="mvp-sale-code">Partner referral code</Label><Input id="mvp-sale-code" value={referralCode} onChange={(event) => setReferralCode(event.target.value)} placeholder="Paste the code from the partner" /></div>
            <div className="space-y-1"><Label htmlFor="mvp-sale-quantity">Quantity sold</Label><Input id="mvp-sale-quantity" type="number" inputMode={saleQuantityStep === '1' ? 'numeric' : 'decimal'} min={saleQuantityStep} step={saleQuantityStep} value={saleQuantity} onChange={(event) => setSaleQuantity(event.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="mvp-sale-subtotal">Product total paid (UGX)</Label><Input id="mvp-sale-subtotal" type="number" inputMode="numeric" min="1" step="1" value={saleSubtotal} onChange={(event) => setSaleSubtotal(event.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="mvp-sale-order">Your order reference (optional)</Label><Input id="mvp-sale-order" value={orderReference} onChange={(event) => setOrderReference(event.target.value)} maxLength={100} /></div>
          </div>
          <p className="text-xs text-muted-foreground">By recording this, you confirm the sale happened and the MVP did not buy the product themselves. Delivery charges are not included in the product total.</p>
          <Button disabled={!saleEnquiryId || !referralCode.trim() || !saleSubtotal || Number(saleSubtotal) <= 0 || Number(saleQuantity) <= 0 || recordSale.isPending} onClick={() => recordSale.mutate()}>{recordSale.isPending ? 'Recording…' : 'Record completed sale'}</Button>
        </section>
      ) : null}

      {merchantConversions.length > 0 ? (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div><h2 className="font-semibold">Partner rewards to settle</h2><p className="text-sm text-muted-foreground">A shop records when it clears and pays a reward. Mudaala does not move or verify the money.</p></div>
          <div className="divide-y">
            {merchantConversions.map((conversion) => (
              <div key={conversion.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{money(conversion.commissionAmount, conversion.currency)} · {conversion.mvp.name}</p><p className="text-xs text-muted-foreground">{conversion.listing.title} · {statusLabel[conversion.status] || conversion.status}</p></div><span className="text-xs text-muted-foreground">{new Date(conversion.confirmedAt).toLocaleDateString()}</span></div>
                {conversion.status === 'PENDING' || conversion.status === 'DISPUTED' ? <Button className="mt-2" size="sm" disabled={!conversion.sale?.buyerConfirmedAt} onClick={() => updateConversion.mutate({ id: conversion.id, body: { action: 'CLEAR' } })}>Clear reward</Button> : null}
                {!conversion.sale?.buyerConfirmedAt && conversion.status !== 'REVERSED' ? <p className="mt-1 text-xs text-muted-foreground">{conversion.sale ? 'Waiting for the linked buyer to confirm receipt.' : 'Record and link this sale in the sales ledger before clearing the reward.'}</p> : null}
                {conversion.status === 'CLEARED' ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <select aria-label="Payment channel" value={paymentConversionId === conversion.id ? paymentChannel : 'MOBILE_MONEY'} onChange={(event) => { setPaymentConversionId(conversion.id); setPaymentChannel(event.target.value) }} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="MOBILE_MONEY">Mobile money</option><option value="CASH">Cash</option><option value="BANK">Bank transfer</option><option value="OTHER">Other</option></select>
                    <Input aria-label="Payment reference" value={paymentConversionId === conversion.id ? paymentReference : ''} onChange={(event) => { setPaymentConversionId(conversion.id); setPaymentReference(event.target.value) }} placeholder="Transaction reference" />
                    <Button size="sm" disabled={paymentConversionId !== conversion.id || paymentReference.trim().length < 3} onClick={() => updateConversion.mutate({ id: conversion.id, body: { action: 'RECORD_PAYMENT', paymentChannel, paymentReference: paymentReference.trim() } })}>Record paid</Button>
                  </div>
                ) : null}
                {conversion.status === 'DISPUTED' && conversion.statusReason ? <p className="mt-2 text-xs text-muted-foreground">MVP's question: {conversion.statusReason}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      </details>

      <p className="text-xs leading-relaxed text-muted-foreground">MVPs earn from genuine completed sales, not sign-ups or clicks. Shops keep ownership of their products and pay partners directly. A payment marked here is recorded by the shop, not independently verified by Mudaala.</p>
    </div>
  )
}
