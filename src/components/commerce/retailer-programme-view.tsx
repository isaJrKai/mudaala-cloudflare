'use client'

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, Store } from 'lucide-react'
import { apiGet, apiPost } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

type Programme = {
  id: string; title: string; description: string; serviceArea: string | null
  openingOrderMinimum: number | null; reorderOrderMinimum: number | null
  supplier: { id: string; name: string; photoUrl: string | null; county: string | null; area: string | null; description: string | null; phone: string | null; whatsapp: string | null }
  criteria: Array<{ id: string; title: string; description: string; importance: string; timing: string; evidenceType: string }>
  products: Array<{ listingId: string; title: string; description: string; category: string; listedPrice: number | null; unit: string | null; photos: string[] }>; hasPrivateProducts?: boolean
}
const money = (value: number | null) => value === null ? 'Discuss with supplier' : new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX', maximumFractionDigits: 0 }).format(value)

export function RetailerProgrammeView({ programmeId }: { programmeId: string }) {
  const { user } = useSession()
  const { setAuthOpen, navigate } = useAppStore()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const programmeQuery = useQuery({
    queryKey: ['public-wholesale-programme', programmeId],
    queryFn: () => apiGet<{ programme: Programme }>('/api/wholesale-programmes/' + programmeId),
    retry: false,
  })
  const programme = programmeQuery.data?.programme
  const application = useMutation({
    mutationFn: () => apiPost<{ application: { id: string; status: string } }>('/api/wholesale-programmes/' + programmeId + '/applications', {
      answers: programme?.criteria.filter((item) => item.timing === 'APPLICATION').map((item) => ({ criterionId: item.id, response: answers[item.id]?.trim() ?? '' })) ?? [],
    }),
    onSuccess: () => setNotice('Your application has been submitted. Open Partnerships to follow the decision and review any offer.'),
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Could not submit your application.'),
  })

  if (programmeQuery.isLoading) return <div className="mx-auto max-w-3xl space-y-4"><Skeleton className="h-12 w-64" /><Skeleton className="h-64" /></div>
  if (programmeQuery.isError || !programme) return <section className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center"><h1 className="text-xl font-semibold">Supplier unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This supplier is not currently accepting retailer connections.</p><Button className="mt-4" variant="outline" onClick={() => navigate({ name: 'browse' })}><ArrowLeft className="mr-2 size-4" aria-hidden />Back to Explore</Button></section>

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <button type="button" onClick={() => navigate({ name: 'browse' })} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Back to Explore</button>
      <header className="rounded-2xl border bg-card p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center overflow-hidden rounded-xl bg-secondary">{programme.supplier.photoUrl ? <img src={programme.supplier.photoUrl} alt="" className="size-full object-cover" /> : <Store className="size-5 text-muted-foreground" aria-hidden />}</span>
          <div><p className="text-xs text-muted-foreground">Supplier</p><p className="font-semibold">{programme.supplier.name}</p><p className="text-xs text-muted-foreground">{[programme.supplier.area, programme.supplier.county, programme.serviceArea].filter(Boolean).join(' · ')}</p></div>
        </div>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">{programme.title}</h1>
        {programme.description ? <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{programme.description}</p> : null}
        <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">Opening order minimum</p><p className="mt-1 font-semibold">{money(programme.openingOrderMinimum)}</p></div><div className="rounded-xl bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">Reorder minimum</p><p className="mt-1 font-semibold">{money(programme.reorderOrderMinimum)}</p></div></div>
      </header>
      <section className="rounded-2xl border bg-card p-5 sm:p-6">
        <div><h2 className="text-lg font-semibold">Products this supplier offers</h2><p className="mt-1 text-sm text-muted-foreground">These are product previews. Prices and any private products are shared after the supplier reviews your request.</p></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">{programme.products.map((product) => <article key={product.listingId} className="overflow-hidden rounded-xl border"><div className="flex aspect-[16/7] items-center justify-center bg-secondary/35">{product.photos[0] ? <img src={product.photos[0]} alt="" className="size-full object-cover" /> : <Store className="size-7 text-muted-foreground" aria-hidden />}</div><div className="p-3"><p className="font-medium">{product.title}</p><p className="mt-1 text-xs text-muted-foreground">{product.category}</p><p className="mt-1 text-xs text-muted-foreground">{product.unit ? 'Supply unit: ' + product.unit : product.listedPrice === null ? '' : 'Retail listing'}{product.listedPrice !== null ? (product.unit ? ' · ' : '') + 'Retail reference: ' + money(product.listedPrice) : ''}</p></div></article>)}</div>{programme.products.length === 0 ? <p className="mt-4 rounded-xl bg-secondary/35 p-4 text-sm text-muted-foreground">This supplier shares product details and prices after reviewing your request.</p> : null}
      </section>
      <section className="rounded-2xl border bg-card p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Apply to become a retailer</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tell the supplier about your retail business. Your answers are shared only with this supplier.</p>
        {!user ? <div className="mt-4 rounded-xl bg-secondary/35 p-4"><p className="text-sm">Sign in and complete your Mudaala business profile before applying.</p><Button className="mt-3" onClick={() => setAuthOpen(true)}>Sign in to apply</Button></div> : (
          <div className="mt-4 space-y-4">
            {programme.criteria.filter((item) => item.timing === 'APPLICATION').map((item) => <div key={item.id} className="space-y-1.5"><div className="flex flex-wrap items-center gap-2"><Label htmlFor={'answer-' + item.id}>{item.title}</Label><span className={'rounded-full px-2 py-0.5 text-[10px] font-medium ' + (item.importance === 'REQUIRED' ? 'bg-primary/10 text-primary' : 'bg-secondary text-muted-foreground')}>{item.importance === 'REQUIRED' ? 'Required' : item.importance === 'PREFERRED' ? 'Preferred' : 'Ongoing'}</span></div>{item.description ? <p className="text-xs text-muted-foreground">{item.description}</p> : null}{item.evidenceType === 'ACKNOWLEDGEMENT' ? (
              <label htmlFor={'answer-' + item.id} className="flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-sm">
                <input id={'answer-' + item.id} type="checkbox" checked={answers[item.id] === 'CONFIRMED'} onChange={(e) => setAnswers((all) => ({ ...all, [item.id]: e.target.checked ? 'CONFIRMED' : '' }))} className="size-4 shrink-0 accent-primary" />
                <span>I confirm this requirement.</span>
              </label>
            ) : <Textarea id={'answer-' + item.id} rows={2} value={answers[item.id] ?? ''} onChange={(e) => setAnswers((all) => ({ ...all, [item.id]: e.target.value }))} placeholder="Your answer" />}</div>)}
            <p className="text-xs text-muted-foreground">Your application uses your existing Mudaala shop name, contact and location. Do not include passwords, PINs or payment credentials.</p>
            <Button disabled={application.isPending || programme.criteria.some((item) => item.timing === 'APPLICATION' && item.importance === 'REQUIRED' && !answers[item.id]?.trim())} onClick={() => application.mutate()}>{application.isPending ? 'Submitting…' : 'Submit retailer application'}</Button>
          </div>
        )}
        {notice ? <div role="status" className="mt-4 space-y-2 text-sm"><p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />{notice}</p>{application.isSuccess ? <Button variant="outline" size="sm" onClick={() => navigate({ name: 'partnerships' })}>View my application</Button> : null}</div> : null}
      </section>
    </div>
  )
}
