'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Handshake, Store } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { apiGet, apiPost, apiFetch } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { Skeleton } from '@/components/ui/skeleton'

type Requirement = { id: string; label: string; description: string; kind: 'REQUIRED' | 'PREFERRED' }
type Programme = { id: string; title: string; description: string; status: string; requirements: Requirement[]; benefits: string[]; termsText: string | null }
type Application = { id: string; status: string; businessNameSnapshot: string; requirementsSnapshot: Requirement[]; answers: Record<string, string>; applicantMessage: string | null; reviewMessage: string | null; createdAt: string; retailer: { id: string; name: string } }
type PublicProgramme = { id: string; title: string; description: string; requirements: Requirement[]; benefits: string[]; termsText: string | null; wholesaler: { id: string; name: string; area: string | null; county: string | null; category: string | null; photoUrl: string | null }; application: { id: string; status: string } | null }

const splitLines = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean)
const makeRequirements = (required: string, preferred: string): Requirement[] => [
  ...splitLines(required).map((label, index) => ({ id: 'required-' + index + '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32), label, description: '', kind: 'REQUIRED' as const })),
  ...splitLines(preferred).map((label, index) => ({ id: 'preferred-' + index + '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32), label, description: '', kind: 'PREFERRED' as const })),
]
const statusCopy: Record<string, string> = { PENDING: 'Waiting for review', NEEDS_INFO: 'More information requested', APPROVED: 'Approved', DECLINED: 'Not approved', WITHDRAWN: 'Withdrawn' }

export function WholesalePartnershipsView() {
  const { user } = useSession()
  const { navigate, setAuthOpen } = useAppStore()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'manage' | 'discover' | 'applications'>('manage')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [requiredText, setRequiredText] = useState('Operate an active retail business\nServe customers in the agreed distribution area')
  const [preferredText, setPreferredText] = useState('Have experience selling this product category')
  const [benefitText, setBenefitText] = useState('Access to wholesale purchasing terms\nDirect relationship with the wholesaler')
  const [termsText, setTermsText] = useState('')
  const [answers, setAnswers] = useState<Record<string, Record<string, string>>>({})
  const [messages, setMessages] = useState<Record<string, string>>({})
  const [termsAccepted, setTermsAccepted] = useState<Record<string, boolean>>({})
  const [reviewMessages, setReviewMessages] = useState<Record<string, string>>({})

  const programmeQuery = useQuery({
    queryKey: ['wholesale-programme', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ programme: Programme | null }>('/api/my/wholesale-programme'),
  })
  const applicationsQuery = useQuery({
    queryKey: ['wholesale-owner-applications', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ applications: Application[] }>('/api/my/wholesale-applications'),
  })
  const publicQuery = useQuery({
    queryKey: ['wholesale-public-programmes', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ programmes: PublicProgramme[] }>('/api/wholesale/programmes'),
  })
  const mineQuery = useQuery({
    queryKey: ['wholesale-my-applications', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ applications: Array<{ id: string; status: string; reviewMessage: string | null; createdAt: string; programme: { title: string; status: string; wholesalerName: string }; requirements: Requirement[] }> }>('/api/wholesale/my-applications'),
  })

  const programme = programmeQuery.data?.programme ?? null
  const ownerApplications = applicationsQuery.data?.applications ?? []
  const publicProgrammes = publicQuery.data?.programmes ?? []

  const saveProgramme = useMutation({
    mutationFn: (status: 'DRAFT' | 'PUBLISHED' | 'PAUSED') => apiFetch('/api/my/wholesale-programme', {
      method: 'PUT',
      body: JSON.stringify({
        title: title.trim(), description: description.trim(), status,
        requirements: makeRequirements(requiredText, preferredText),
        benefits: splitLines(benefitText), termsText: termsText.trim() || null,
      }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['wholesale-programme'] })
    },
  })
  const apply = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { answers: Record<string, string>; applicantMessage: string; acceptTerms: boolean } }) =>
      apiPost('/api/wholesale/programmes/' + encodeURIComponent(id) + '/apply', payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['wholesale-public-programmes'] })
      await queryClient.invalidateQueries({ queryKey: ['wholesale-my-applications'] })
    },
  })
  const review = useMutation({
    mutationFn: ({ id, decision, message }: { id: string; decision: 'NEEDS_INFO' | 'APPROVE' | 'DECLINE'; message: string }) =>
      apiFetch('/api/my/wholesale-applications/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ decision, message }) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['wholesale-owner-applications'] })
    },
  })
  const resubmit = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { answers: Record<string, string>; applicantMessage: string } }) =>
      apiFetch('/api/wholesale/my-applications/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['wholesale-my-applications'] })
      await queryClient.invalidateQueries({ queryKey: ['wholesale-public-programmes'] })
    },
  })

  // Populate the editor once when the saved programme is first loaded.
  const [loadedProgrammeId, setLoadedProgrammeId] = useState<string | null>(null)
  /* eslint-disable react-hooks/set-state-in-effect -- Hydrate controlled editor fields after the async programme query resolves. */
  useEffect(() => {
    if (!programme || loadedProgrammeId === programme.id) return
    setLoadedProgrammeId(programme.id)
    setTitle(programme.title)
    setDescription(programme.description)
    setRequiredText(programme.requirements.filter((item) => item.kind === 'REQUIRED').map((item) => item.label).join('\n'))
    setPreferredText(programme.requirements.filter((item) => item.kind === 'PREFERRED').map((item) => item.label).join('\n'))
    setBenefitText(programme.benefits.join('\n'))
    setTermsText(programme.termsText ?? '')
  }, [programme, loadedProgrammeId])
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!user) return <div className="rounded-2xl border bg-card p-6 text-center"><Handshake className="mx-auto size-8 text-primary" /><h1 className="mt-3 text-lg font-semibold">Retailer partnerships</h1><p className="mt-1 text-sm text-muted-foreground">Sign in to create a retailer programme or apply to join a wholesaler.</p><Button className="mt-4" onClick={() => setAuthOpen(true)}>Sign in</Button></div>
  if (programmeQuery.isLoading || applicationsQuery.isLoading || publicQuery.isLoading || mineQuery.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /><Skeleton className="h-32" /></div>

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" className="-ml-2 gap-1" onClick={() => navigate({ name: 'business' })}><ArrowLeft className="size-4" /> My Business</Button>
      <header className="space-y-1"><p className="text-xs font-semibold uppercase tracking-wider text-primary">Wholesale network</p><h1 className="text-2xl font-semibold tracking-tight">Retailer partnerships</h1><p className="max-w-2xl text-sm text-muted-foreground">Set your retailer standards, review applications and discover wholesale networks to join.</p></header>
      <div className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1" role="tablist" aria-label="Retailer partnership sections">
        {([{id:'manage',label:'My programme'},{id:'discover',label:'Find wholesalers'},{id:'applications',label:'My applications'}] as const).map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab===item.id} onClick={() => setTab(item.id)} className={'shrink-0 rounded-lg px-3 py-2 text-sm font-medium '+(tab===item.id?'bg-primary text-primary-foreground':'text-muted-foreground hover:bg-secondary')}>{item.label}</button>)}
      </div>

      {tab === 'manage' ? (
        <div className="space-y-4">
          <section className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">Define your retailer standards</h2><p className="mt-1 text-sm text-muted-foreground">Choose what every applicant must meet and what gives them an advantage.</p></div><span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">{programme?.status ?? 'Not created'}</span></div>
            <div className="mt-4 grid gap-3">
              <div className="space-y-1.5"><Label htmlFor="wholesale-title">Programme name</Label><Input id="wholesale-title" value={title} onChange={(e)=>setTitle(e.target.value)} maxLength={100} placeholder="e.g. Approved Retailer Network" /></div>
              <div className="space-y-1.5"><Label htmlFor="wholesale-description">What is this partnership about?</Label><Textarea id="wholesale-description" value={description} onChange={(e)=>setDescription(e.target.value)} rows={3} maxLength={1500} placeholder="Explain who you want to work with and how the relationship works." /></div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="wholesale-required">Required standards</Label><Textarea id="wholesale-required" value={requiredText} onChange={(e)=>setRequiredText(e.target.value)} rows={5} /><p className="text-xs text-muted-foreground">One requirement per line. Applicants must answer each one.</p></div>
                <div className="space-y-1.5"><Label htmlFor="wholesale-preferred">Preferred qualities</Label><Textarea id="wholesale-preferred" value={preferredText} onChange={(e)=>setPreferredText(e.target.value)} rows={5} /><p className="text-xs text-muted-foreground">Helpful qualities, not automatic rejection criteria.</p></div>
              </div>
              <div className="space-y-1.5"><Label htmlFor="wholesale-benefits">What approved retailers receive</Label><Textarea id="wholesale-benefits" value={benefitText} onChange={(e)=>setBenefitText(e.target.value)} rows={3} /><p className="text-xs text-muted-foreground">One benefit per line. Only describe benefits you can currently provide.</p></div>
              <div className="space-y-1.5"><Label htmlFor="wholesale-terms">Additional terms (optional)</Label><Textarea id="wholesale-terms" value={termsText} onChange={(e)=>setTermsText(e.target.value)} rows={3} /></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" disabled={saveProgramme.isPending || !title.trim() || !description.trim()} onClick={()=>saveProgramme.mutate('DRAFT')}>Save draft</Button>
              <Button disabled={saveProgramme.isPending || !title.trim() || !description.trim() || !requiredText.trim()} onClick={()=>saveProgramme.mutate('PUBLISHED')}>{programme?.status === 'PUBLISHED' ? 'Update published programme' : 'Publish programme'}</Button>
              {programme?.status === 'PUBLISHED' ? <Button variant="ghost" disabled={saveProgramme.isPending} onClick={()=>saveProgramme.mutate('PAUSED')}>Pause applications</Button> : null}
            </div>
            {saveProgramme.isError ? <p role="alert" className="mt-3 text-sm text-destructive">{saveProgramme.error instanceof Error ? saveProgramme.error.message : 'Could not save programme.'}</p> : null}
            {saveProgramme.isSuccess ? <p className="mt-3 text-sm text-emerald-700">Programme saved.</p> : null}
          </section>
          <section className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Retailer applications</h2><p className="mt-1 text-sm text-muted-foreground">Review businesses asking to join your network.</p></div><span className="text-sm tabular-nums text-muted-foreground">{ownerApplications.length}</span></div>
            {ownerApplications.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No applications yet. Publish your programme to start receiving applications.</p> : <div className="mt-3 divide-y">{ownerApplications.map((item)=> <article key={item.id} className="space-y-3 py-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-medium">{item.businessNameSnapshot}</h3><p className="text-xs text-muted-foreground">Applicant: {item.retailer.name} · {new Date(item.createdAt).toLocaleDateString()}</p></div><span className="rounded-full bg-secondary px-2.5 py-1 text-xs">{statusCopy[item.status] ?? item.status}</span></div><dl className="grid gap-2 sm:grid-cols-2">{Object.entries(item.answers ?? {}).map(([key,value])=><div key={key} className="rounded-lg bg-secondary/50 p-3"><dt className="text-xs text-muted-foreground">{item.requirementsSnapshot.find((r)=>r.id===key)?.label ?? key}</dt><dd className="mt-1 text-sm">{value}</dd></div>)}</dl>{item.applicantMessage ? <p className="text-sm text-muted-foreground">{item.applicantMessage}</p> : null}{['PENDING','NEEDS_INFO'].includes(item.status) ? <div className="space-y-2"><Input value={reviewMessages[item.id] ?? ''} onChange={(e)=>setReviewMessages((s)=>({...s,[item.id]:e.target.value}))} placeholder="Message the retailer (required for more info or decline)" /><div className="flex flex-wrap gap-2"><Button size="sm" disabled={review.isPending} onClick={()=>review.mutate({id:item.id,decision:'APPROVE',message:reviewMessages[item.id] ?? ''})}>Approve</Button><Button size="sm" variant="outline" disabled={review.isPending || !(reviewMessages[item.id] ?? '').trim()} onClick={()=>review.mutate({id:item.id,decision:'NEEDS_INFO',message:reviewMessages[item.id] ?? ''})}>Request information</Button><Button size="sm" variant="ghost" disabled={review.isPending || !(reviewMessages[item.id] ?? '').trim()} onClick={()=>review.mutate({id:item.id,decision:'DECLINE',message:reviewMessages[item.id] ?? ''})}>Decline</Button></div></div> : item.reviewMessage ? <p className="rounded-lg bg-secondary/50 p-3 text-sm">{item.reviewMessage}</p> : null}</article>)}</div>}
          </section>
        </div>
      ) : null}

      {tab === 'discover' ? <section className="space-y-3">{publicProgrammes.length===0 ? <div className="rounded-2xl border border-dashed p-8 text-center"><Store className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 font-semibold">No open programmes yet</h2><p className="mt-1 text-sm text-muted-foreground">When wholesalers publish retailer programmes, they will appear here.</p></div> : publicProgrammes.map((item)=><article key={item.id} className="rounded-2xl border bg-card p-4 sm:p-5"><div className="flex items-start gap-3"><div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-secondary">{item.wholesaler.photoUrl ? <img src={item.wholesaler.photoUrl} alt="" className="size-full object-cover" /> : <Store className="size-5 text-primary" />}</div><div className="min-w-0 flex-1"><h2 className="font-semibold">{item.title}</h2><p className="text-sm text-muted-foreground">{item.wholesaler.name} · {[item.wholesaler.area,item.wholesaler.county].filter(Boolean).join(', ')}</p></div></div><p className="mt-3 text-sm leading-relaxed">{item.description}</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><div><p className="text-xs font-semibold text-muted-foreground">Required</p>{item.requirements.filter((r)=>r.kind==='REQUIRED').map((r)=><p key={r.id} className="mt-1 text-sm">• {r.label}</p>)}</div><div><p className="text-xs font-semibold text-muted-foreground">Preferred</p>{item.requirements.filter((r)=>r.kind==='PREFERRED').map((r)=><p key={r.id} className="mt-1 text-sm">• {r.label}</p>)}</div></div>{item.benefits.length ? <div className="mt-3"><p className="text-xs font-semibold text-muted-foreground">What approved retailers receive</p>{item.benefits.map((benefit)=><p key={benefit} className="mt-1 text-sm">• {benefit}</p>)}</div> : null}{item.termsText ? <details className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Read additional programme terms</summary><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{item.termsText}</p></details> : null}{item.application ? <p className="mt-4 rounded-lg bg-secondary/60 p-3 text-sm">{statusCopy[item.application.status] ?? item.application.status}</p> : <div className="mt-4 space-y-2">{item.requirements.filter((r)=>r.kind==='REQUIRED').map((r)=><div key={r.id} className="space-y-1"><Label htmlFor={item.id+'-'+r.id}>{r.label}</Label><Textarea id={item.id+'-'+r.id} rows={2} value={answers[item.id]?.[r.id] ?? ''} onChange={(e)=>setAnswers((s)=>({...s,[item.id]:{...(s[item.id]??{}),[r.id]:e.target.value}}))} placeholder="Tell the wholesaler about your business" /></div>)}<Textarea rows={2} value={messages[item.id] ?? ''} onChange={(e)=>setMessages((s)=>({...s,[item.id]:e.target.value}))} placeholder="A short introduction (optional)" />{item.termsText ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={termsAccepted[item.id] ?? false} onChange={(e)=>setTermsAccepted((s)=>({...s,[item.id]:e.target.checked}))} className="mt-1" /><span>I have read and agree to the wholesaler's additional programme terms.</span></label> : null}<Button disabled={apply.isPending || item.requirements.filter((r)=>r.kind==='REQUIRED').some((r)=>!(answers[item.id]?.[r.id] ?? '').trim()) || Boolean(item.termsText && !termsAccepted[item.id])} onClick={()=>apply.mutate({id:item.id,payload:{answers:answers[item.id]??{},applicantMessage:messages[item.id]??'',acceptTerms:termsAccepted[item.id]??false}})}>Apply to become a retailer</Button></div>}</article>)}</section> : null}

      {tab === 'applications' ? <section className="rounded-2xl border bg-card p-4 sm:p-5"><h2 className="font-semibold">Your retailer applications</h2><p className="mt-1 text-sm text-muted-foreground">Track each wholesaler's response and any next steps.</p>{(mineQuery.data?.applications ?? []).length===0 ? <p className="py-8 text-center text-sm text-muted-foreground">You have not applied to a wholesaler yet.</p> : <div className="mt-3 divide-y">{mineQuery.data?.applications.map((item)=><article key={item.id} className="py-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-medium">{item.programme.title}</h3><p className="text-sm text-muted-foreground">{item.programme.wholesalerName}</p></div><span className="rounded-full bg-secondary px-2.5 py-1 text-xs">{statusCopy[item.status] ?? item.status}</span></div>{item.reviewMessage ? <p className="mt-2 rounded-lg bg-secondary/50 p-3 text-sm">{item.reviewMessage}</p> : null}{item.status === 'NEEDS_INFO' ? <div className="mt-3 space-y-2"><p className="text-sm font-medium">Update your answers</p>{item.requirements.filter((r)=>r.kind==='REQUIRED').map((r)=><div key={r.id} className="space-y-1"><Label htmlFor={'update-'+item.id+'-'+r.id}>{r.label}</Label><Textarea id={'update-'+item.id+'-'+r.id} rows={2} value={answers[item.id]?.[r.id] ?? ''} onChange={(e)=>setAnswers((s)=>({...s,[item.id]:{...(s[item.id]??{}),[r.id]:e.target.value}}))} /></div>)}<Button size="sm" disabled={resubmit.isPending || item.requirements.filter((r)=>r.kind==='REQUIRED').some((r)=>!(answers[item.id]?.[r.id] ?? '').trim())} onClick={()=>resubmit.mutate({id:item.id,payload:{answers:answers[item.id]??{},applicantMessage:messages[item.id]??''}})}>Send updated application</Button></div> : null}</article>)}</div>}</section> : null}
      <p className="text-xs text-muted-foreground">Retailer approval records your business relationship only. Wholesale pricing, credit, stock reservation, dropshipping and order checkout are separate permissions and are not activated by this application.</p>
    </div>
  )
}
