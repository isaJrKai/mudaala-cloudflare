'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, Copy, Handshake, Plus, Store, Users } from 'lucide-react'
import { apiFetch, apiGet, apiPatch, apiPost } from '@/lib/client'
import type { Listing } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { PhotoPicker } from '@/components/commerce/photo-picker'

type Criterion = {
  id?: string; title: string; description: string
  importance: 'REQUIRED' | 'PREFERRED' | 'ONGOING'
  timing: 'APPLICATION' | 'BEFORE_FIRST_ORDER' | 'ONGOING'
  evidenceType: 'TEXT' | 'ACKNOWLEDGEMENT'; sortOrder: number
}
type ProgrammeProduct = { listingId: string; wholesalePrice: number; minimumQuantity: number; packIncrement: number; unit?: string | null }
type SupplierCatalogueItem = { id: string; title: string; description: string; category: string; photos: string; unit: string | null; availabilityStatus: string; isPublicPreview: boolean }
type SupplyProductOption = { id: string; title: string; category: string; price: number | null; unit: string | null; source: 'RETAIL' | 'SUPPLIER' }
type Programme = {
  id: string; title: string; description: string; serviceArea: string | null; updatedAt?: string; status: 'DRAFT' | 'ACTIVE' | 'PAUSED'
  openingOrderMinimum: number | null; reorderOrderMinimum: number | null
  criteria: Array<Criterion & { id: string; isActive: boolean }>
  products: Array<ProgrammeProduct & { id: string; listing: { id: string; title: string; category: string; price: number | null; unit: string | null; photos: string; isPrivate?: boolean; isPublicPreview?: boolean } }>
}
type ProgrammeDraft = {
  title: string
  description: string
  serviceArea: string
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED'
  openingMinimum: string
  reorderMinimum: string
  criteria: Criterion[]
  products: Record<string, ProgrammeProduct>
}

type Application = {
  id: string; status: string; businessName: string; businessPhone: string; businessArea: string | null
  submittedAt: string; answers: Array<{ criterionId: string; response: string }>
  informationRequest: string | null; decisionReason: string | null
  retailer: { id: string; name: string; profile: { businessName: string | null; phone: string | null; county: string | null; area: string | null; description: string | null } | null }
}
type PublicProgramme = {
  id: string; title: string; description: string; serviceArea: string | null
  openingOrderMinimum: number | null
  supplier: { id: string; name: string; photoUrl: string | null; county: string | null; area: string | null }
  products: Array<{ listingId: string; title: string; category: string; photo: string | null }>
}
type SupplierRestockStart = { task_id: string; status: string; task_access_token: string }
type SupplierRestockTask = {
  task_id: string
  status: string
  result: { summary: string; warnings: string[]; reason_codes: string[]; confidence: number | null } | null
  refusal_reason: string | null
  attempts: number
  created_at: number
  finished_at: number | null
}
type SupplierRestockPolling = { task: SupplierRestockTask }

type RetailerApplication = {
  id: string; status: string; submittedAt: string; answers: Array<{ criterionId: string; response: string }>
  informationRequest: string | null; decisionReason: string | null; reapplyAt: string | null
  supplier: { id: string; name: string; phone: string | null; whatsapp: string | null; county: string | null; area: string | null; photoUrl: string | null }
  programme: {
    id: string; title: string; description: string;
    openingOrderMinimum: number | null; reorderOrderMinimum: number | null;
    criteria: Array<{ id: string; title: string; description: string; importance: string; timing: string; evidenceType: string }>
    preOrderRequirements: Array<{ id: string; title: string; description: string; importance: string; response: string }>
    preOrderReady: boolean
  }
  partnership: null | {
    id: string; status: string; paymentMethod: string; conditionText: string | null;
    termsVersion: string | null; proposedStatus: string | null; acceptedTermsAt: string | null;
    offeredProducts: Array<{ listingId: string; title: string; category: string; description: string; photos: string[]; listedPrice: number | null; unit: string | null; wholesalePrice: number; potentialPriceGap: number | null; minimumQuantity: number; packIncrement: number }>
    products: Array<{ listingId: string; title: string; category: string; description: string; photos: string[]; listedPrice: number | null; unit: string | null; wholesalePrice: number; potentialPriceGap: number | null; minimumQuantity: number; packIncrement: number }>
  }
}

const ugx = (value: number | null) => value === null ? 'Not set' : new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX', maximumFractionDigits: 0 }).format(value)
const statusLabel: Record<string, string> = {
  SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under review', NEEDS_INFORMATION: 'More information needed',
  PENDING_ACCEPTANCE: 'Offer awaiting your acceptance',
  APPROVED: 'Approved', CONDITIONAL: 'Approved with conditions', DECLINED: 'Not approved',
  ACTIVE: 'Active partnership', PAUSED: 'Paused', SUSPENDED: 'Suspended', ENDED: 'Ended',
}
const defaultCriteria: Criterion[] = [
  { title: 'Operating retail business', description: 'Tell us about your shop or retail operation.', importance: 'REQUIRED', timing: 'APPLICATION', evidenceType: 'TEXT', sortOrder: 0 },
  { title: 'Business location', description: 'Share the town or area where you serve customers.', importance: 'REQUIRED', timing: 'APPLICATION', evidenceType: 'TEXT', sortOrder: 1 },
  { title: 'Relevant product experience', description: 'Experience serving customers in this product category.', importance: 'PREFERRED', timing: 'APPLICATION', evidenceType: 'TEXT', sortOrder: 2 },
]

export function PartnershipsView() {
  const { user } = useSession()
  const { setAuthOpen, navigate } = useAppStore()
  const qc = useQueryClient()
  const [tab, setTab] = useState<'programme' | 'applications' | 'retailer' | 'discover'>('programme')
  const [programmeDraft, setProgrammeDraft] = useState<ProgrammeDraft | null>(null)
  const [selectedApplication, setSelectedApplication] = useState('')
  const [reviewMessage, setReviewMessage] = useState('')
  const [reviewNote, setReviewNote] = useState('')
  const [conditionalProducts, setConditionalProducts] = useState<string[]>([])
  const [conditionalText, setConditionalText] = useState('')
  const [feedback, setFeedback] = useState('')
  const [copied, setCopied] = useState(false)
  const [showAddSupplierProduct, setShowAddSupplierProduct] = useState(false)
  const [newProductTitle, setNewProductTitle] = useState('')
  const [newProductCategory, setNewProductCategory] = useState('')
  const [newProductDescription, setNewProductDescription] = useState('')
  const [newProductUnit, setNewProductUnit] = useState('')
  const [newProductPhotos, setNewProductPhotos] = useState<string[]>([])
  const [newProductPreview, setNewProductPreview] = useState(true)
  const [supplierSearch, setSupplierSearch] = useState('')
  const [restockTask, setRestockTask] = useState<{ taskId: string; accessToken: string; startedAt: number } | null>(null)
  const [restockTimedOutState, setRestockTimedOutState] = useState(false)

  const discoverQuery = useQuery({
    queryKey: ['public-wholesale-programmes'],
    queryFn: () => apiGet<{ programmes: PublicProgramme[] }>('/api/wholesale-programmes'),
    staleTime: 60_000,
  })
  const programmeQuery = useQuery({
    queryKey: ['wholesale-programme', user?.id], enabled: Boolean(user),
    queryFn: () => apiGet<{ programme: Programme | null }>('/api/my/wholesale-programme'), retry: false,
  })
  const applicationsQuery = useQuery({
    queryKey: ['wholesale-applications', user?.id], enabled: Boolean(user),
    queryFn: () => apiGet<{ applications: Application[] }>('/api/my/wholesale-applications'), retry: false,
  })
  const retailerQuery = useQuery({
    queryKey: ['retailer-applications', user?.id], enabled: Boolean(user),
    queryFn: () => apiGet<{ applications: RetailerApplication[] }>('/api/my/retailer-applications'), retry: false,
  })
  const listingsQuery = useQuery({
    queryKey: ['my-listings'], enabled: Boolean(user),
    queryFn: () => apiGet<{ listings: Listing[] }>('/api/my/listings'), retry: false,
  })
  const supplierCatalogueQuery = useQuery({
    queryKey: ['my-supplier-catalogue', user?.id], enabled: Boolean(user),
    queryFn: () => apiGet<{ items: SupplierCatalogueItem[] }>('/api/my/supplier-catalogue'), retry: false,
  })
  const supplierRestockQuery = useQuery<SupplierRestockPolling>({
    queryKey: ['hermes-supplier-restock', user?.id, restockTask?.taskId],
    enabled: Boolean(user && restockTask),
    queryFn: () => {
      if (!restockTask) throw new Error('No supplier restock task is active')
      return apiGet<SupplierRestockPolling>(
        '/api/hermes/supplier-restock?taskId=' + encodeURIComponent(restockTask.taskId),
        { headers: { 'x-mudaala-hermes-task-access': restockTask.accessToken } },
      )
    },
    retry: false,
    refetchInterval: (query) => {
      const task = query.state.data?.task
      if (query.state.error) return false
      if (task && ['SUCCEEDED', 'REFUSED', 'CANCELLED', 'DEAD'].includes(task.status)) return false
      if (restockTask && Date.now() - restockTask.startedAt >= 4 * 60_000) return false
      return 2_000
    },
    refetchIntervalInBackground: false,
  })

  const startSupplierRestock = useMutation({
    mutationFn: () => apiPost<SupplierRestockStart>('/api/hermes/supplier-restock', {}),
    onSuccess: (response) => {
      setRestockTimedOutState(false)
      setRestockTask({
        taskId: response.task_id,
        accessToken: response.task_access_token,
        startedAt: Date.now(),
      })
    },
    onError: (error) => setFeedback(error instanceof Error ? error.message : 'Supplier restock review could not be started.'),
  })

  const programme = programmeQuery.data?.programme ?? null
  const listings = listingsQuery.data?.listings ?? []
  const availableListings = useMemo(() => listings.filter((item) => item.type === 'OFFER' && item.status === 'ACTIVE'), [listings])
  const availableProducts = useMemo<SupplyProductOption[]>(() => [
    ...availableListings.map((item) => ({ id: item.id, title: item.title, category: item.category, price: item.price, unit: item.unit ?? null, source: 'RETAIL' as const })),
    ...(supplierCatalogueQuery.data?.items ?? []).map((item) => ({ id: item.id, title: item.title, category: item.category, price: null, unit: item.unit, source: 'SUPPLIER' as const })),
  ], [availableListings, supplierCatalogueQuery.data?.items])
  const incoming = applicationsQuery.data?.applications ?? []
  const outgoing = retailerQuery.data?.applications ?? []
  const acceptedSupplierCount = outgoing.filter((item) =>
    Boolean(item.partnership?.acceptedTermsAt) &&
    ['ACTIVE', 'CONDITIONAL'].includes(item.partnership?.status ?? ''),
  ).length
  const restockTaskStatus = supplierRestockQuery.data?.task.status
  const restockTaskTerminal = Boolean(restockTaskStatus && ['SUCCEEDED', 'REFUSED', 'CANCELLED', 'DEAD'].includes(restockTaskStatus))
  const restockTimedOut = Boolean(restockTask && !restockTaskTerminal && restockTimedOutState)
  const restockNeedsStatusCheck = Boolean(restockTask && (supplierRestockQuery.isError || restockTimedOut))

  useEffect(() => {
    if (!restockTask || restockTaskTerminal) return
    const remainingMs = Math.max(0, 4 * 60_000 - (Date.now() - restockTask.startedAt))
    const timeoutId = window.setTimeout(() => setRestockTimedOutState(true), remainingMs)
    return () => window.clearTimeout(timeoutId)
  }, [restockTask, restockTaskTerminal])

  const matchingSuppliers = useMemo(() => {
    const query = supplierSearch.trim().toLocaleLowerCase()
    const suppliers = discoverQuery.data?.programmes ?? []
    if (!query) return suppliers
    return suppliers.filter((item) => [
      item.supplier.name,
      item.title,
      item.description,
      item.serviceArea ?? '',
      item.supplier.area ?? '',
      item.supplier.county ?? '',
      ...item.products.flatMap((product) => [product.title, product.category]),
    ].join(' ').toLocaleLowerCase().includes(query))
  }, [discoverQuery.data?.programmes, supplierSearch])
  const pendingCount = incoming.filter((item) => ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'].includes(item.status)).length
  const selectedIncoming = incoming.find((item) => item.id === selectedApplication) ?? null

  const baseProgrammeDraft = useMemo<ProgrammeDraft>(() => ({
    title: programme?.title ?? 'Supply offer',
    description: programme?.description ?? '',
    serviceArea: programme?.serviceArea ?? '',
    status: programme?.status ?? 'DRAFT',
    openingMinimum: programme?.openingOrderMinimum?.toString() ?? '',
    reorderMinimum: programme?.reorderOrderMinimum?.toString() ?? '',
    criteria: programme
      ? programme.criteria.filter((item) => item.isActive).map((item) => ({
          id: item.id, title: item.title, description: item.description,
          importance: item.importance, timing: item.timing, evidenceType: item.evidenceType,
          sortOrder: item.sortOrder,
        }))
      : defaultCriteria,
    products: programme
      ? Object.fromEntries(programme.products.map((item) => [item.listingId, {
          listingId: item.listingId,
          wholesalePrice: item.wholesalePrice,
          minimumQuantity: item.minimumQuantity,
          packIncrement: item.packIncrement,
          unit: item.unit ?? item.listing.unit ?? null,
        }]))
      : {},
  }), [programme])
  const currentDraft = programmeDraft ?? baseProgrammeDraft
  const { title, description, serviceArea, status: programmeStatus, openingMinimum, reorderMinimum, criteria, products } = currentDraft
  const updateProgrammeDraft = (patch: Partial<ProgrammeDraft>) => {
    setProgrammeDraft((current) => ({ ...(current ?? baseProgrammeDraft), ...patch }))
  }
  const programmeAccessDenied = !user || (programmeQuery.error as (Error & { status?: number }) | null)?.status === 403
  const activeTab = !user
    ? 'discover'
    : programmeAccessDenied && (tab === 'programme' || tab === 'applications')
      ? 'retailer'
      : tab

  const saveProgramme = useMutation({
    mutationFn: async (status?: 'DRAFT' | 'ACTIVE' | 'PAUSED') => {
      const selectedProducts = Object.values(currentDraft.products)
      return apiFetch<{ programme: Programme }>('/api/my/wholesale-programme', {
        method: 'PUT',
        body: JSON.stringify({
          title: currentDraft.title,
          description: currentDraft.description,
          serviceArea: currentDraft.serviceArea.trim() || null,
          status: status ?? currentDraft.status,
          openingOrderMinimum: currentDraft.openingMinimum.trim() ? Number(currentDraft.openingMinimum) : null,
          reorderOrderMinimum: currentDraft.reorderMinimum.trim() ? Number(currentDraft.reorderMinimum) : null,
          criteria: currentDraft.criteria.map((item, index) => ({ ...item, sortOrder: index })),
          products: selectedProducts,
        }),
      })
    },
    onSuccess: async (data) => {
      setFeedback('Your supply offer has been saved.')
      setProgrammeDraft(null)
      await qc.setQueryData(['wholesale-programme', user?.id], { programme: data.programme })
      await qc.invalidateQueries({ queryKey: ['wholesale-programme', user?.id] })
    },
    onError: (error) => setFeedback(error instanceof Error ? error.message : 'Could not save your supply offer.'),
  })
  const createSupplierProduct = useMutation({
    mutationFn: () => apiPost<{ item: SupplierCatalogueItem }>('/api/my/supplier-catalogue', {
      title: newProductTitle,
      category: newProductCategory,
      description: newProductDescription,
      unit: newProductUnit.trim(),
      photos: newProductPhotos,
      isPublicPreview: newProductPreview,
    }),
    onSuccess: async ({ item }) => {
      const base = programmeDraft ?? baseProgrammeDraft
      setProgrammeDraft({
        ...base,
        products: {
          ...base.products,
          [item.id]: { listingId: item.id, wholesalePrice: 0, minimumQuantity: 1, packIncrement: 1, unit: item.unit },
        },
      })
      setNewProductTitle('')
      setNewProductCategory('')
      setNewProductDescription('')
      setNewProductUnit('')
      setNewProductPhotos([])
      setNewProductPreview(true)
      setShowAddSupplierProduct(false)
      setFeedback('Product added. Set its supply price and minimum quantity below.')
      await qc.invalidateQueries({ queryKey: ['my-supplier-catalogue', user?.id] })
    },
    onError: (error) => setFeedback(error instanceof Error ? error.message : 'Could not add this supplier product.'),
  })
  const decision = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => apiPatch<{ application: { id: string; status: string } }>('/api/my/wholesale-applications/' + id, body),
    onSuccess: async (data) => {
      setFeedback(statusLabel[data.application.status] ?? 'Application updated.')
      setReviewMessage(''); setReviewNote(''); setConditionalText('')
      setSelectedApplication('')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wholesale-applications', user?.id] }),
        qc.invalidateQueries({ queryKey: ['retailer-applications'] }),
      ])
    },
    onError: (error) => setFeedback(error instanceof Error ? error.message : 'Could not update the application.'),
  })

  if (programmeQuery.isLoading || listingsQuery.isLoading || supplierCatalogueQuery.isLoading || applicationsQuery.isLoading || retailerQuery.isLoading) {
    return <div className="space-y-4" aria-busy="true"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
  }

  const updateProduct = (listing: SupplyProductOption, field: 'wholesalePrice' | 'minimumQuantity' | 'packIncrement' | 'unit', value: number | string) => {
    const current = products[listing.id]
    updateProgrammeDraft({
      products: {
        ...products,
        [listing.id]: {
          ...(current ?? {
            listingId: listing.id,
            wholesalePrice: 0,
            minimumQuantity: 1,
            packIncrement: 1,
            unit: listing.unit,
          }),
          [field]: value,
        },
      },
    })
  }
  const copyProgrammeLink = async () => {
    if (!programme?.id) return
    const link = window.location.origin + '/#/retailer-programme/' + programme.id
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }
    catch { setFeedback('Copy is unavailable in this browser. Share this link: ' + link) }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Commerce relationships</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Partnerships</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Build and manage your retailer network, agree on commercial access and grow beyond your immediate reach.</p>
        </div>
        {user ? <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate({ name: 'mvps' })}>Manage MVPs</Button>
        </div> : null}
      </header>

      <nav aria-label="Partnership sections" className="flex flex-wrap gap-2">
        {([
          ...(!programmeAccessDenied ? [
            ['programme', 'Supply to retailers'],
            ['applications', 'Applications' + (pendingCount ? ' · ' + pendingCount : '')],
          ] as const : []),
          ...(user ? [['retailer', 'My supplier connections'] as const] : []),
          ['discover', 'Find Suppliers'],
        ]).map(([key, label]) => (
          <button key={key} type="button" onClick={() => {
              setTab(key as typeof tab)
              if (key === 'retailer') void retailerQuery.refetch()
              if (key === 'applications') void applicationsQuery.refetch()
            }}
            aria-current={activeTab === key ? 'page' : undefined}
            className={'rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ' + (activeTab === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-foreground/75 hover:bg-secondary')}>
            {label}
          </button>
        ))}
      </nav>

      {feedback ? <div role="status" className="rounded-xl border bg-secondary/40 px-4 py-3 text-sm">{feedback}</div> : null}

      {activeTab === 'programme' ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,.8fr)]">
          <div className="space-y-5">
            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="text-lg font-semibold">Supply to retailers</h2><p className="mt-1 text-sm text-muted-foreground">Tell retailers what you offer and what it takes to partner with you.</p></div>
                <span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (programmeStatus === 'ACTIVE' ? 'bg-primary/10 text-primary' : 'bg-secondary text-muted-foreground')}>{programmeStatus === 'ACTIVE' ? 'Published' : programmeStatus === 'PAUSED' ? 'Paused' : 'Draft'}</span>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wholesale-title">Supply offer name</Label><Input id="wholesale-title" value={title} maxLength={80} onChange={(e) => updateProgrammeDraft({ title: e.target.value })} /></div>
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wholesale-description">What retailers can expect</Label><Textarea id="wholesale-description" value={description} onChange={(e) => updateProgrammeDraft({ description: e.target.value })} rows={3} maxLength={1000} placeholder="Describe your products, service and how your retailer network works." /></div>
                <div className="space-y-1.5"><Label htmlFor="wholesale-area">Service area</Label><Input id="wholesale-area" value={serviceArea} onChange={(e) => updateProgrammeDraft({ serviceArea: e.target.value })} placeholder="e.g. Kampala and Wakiso" /></div>
                <div className="space-y-1.5"><Label htmlFor="wholesale-open-min">Minimum first order (UGX)</Label><Input id="wholesale-open-min" type="number" min="0" value={openingMinimum} onChange={(e) => updateProgrammeDraft({ openingMinimum: e.target.value })} placeholder="Optional" /></div>
                <div className="space-y-1.5"><Label htmlFor="wholesale-reorder-min">Minimum reorder (UGX)</Label><Input id="wholesale-reorder-min" type="number" min="0" value={reorderMinimum} onChange={(e) => updateProgrammeDraft({ reorderMinimum: e.target.value })} placeholder="Optional" /></div>
              </div>
            </section>

            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Retailer standards</h2><p className="mt-1 text-sm text-muted-foreground">Choose what applicants must answer and what you expect after approval.</p></div><Button variant="outline" size="sm" onClick={() => updateProgrammeDraft({ criteria: [...criteria, { title: '', description: '', importance: 'REQUIRED', timing: 'APPLICATION', evidenceType: 'TEXT', sortOrder: criteria.length }] })}><Plus className="mr-1 size-4" aria-hidden /> Add standard</Button></div>
              <div className="mt-4 space-y-3">
                {criteria.map((item, index) => (
                  <div key={item.id ?? 'new-' + index} className="rounded-xl border border-border/70 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input aria-label="Requirement title" value={item.title} onChange={(e) => updateProgrammeDraft({ criteria: criteria.map((x, i) => i === index ? { ...x, title: e.target.value } : x) })} placeholder="e.g. Operating retail shop" />
                      <Button type="button" variant="ghost" size="sm" onClick={() => updateProgrammeDraft({ criteria: criteria.filter((_, i) => i !== index) })}>Remove</Button>
                    </div>
                    <Textarea className="mt-2" aria-label="Requirement description" value={item.description} onChange={(e) => updateProgrammeDraft({ criteria: criteria.map((x, i) => i === index ? { ...x, description: e.target.value } : x) })} rows={2} placeholder="Explain what the retailer should provide." />
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <select aria-label="Requirement type" className="h-10 rounded-md border bg-background px-3 text-sm" value={item.importance} onChange={(e) => updateProgrammeDraft({ criteria: criteria.map((x, i) => i === index ? { ...x, importance: e.target.value as Criterion['importance'] } : x) })}>
                        <option value="REQUIRED">Required</option><option value="PREFERRED">Preferred</option><option value="ONGOING">Ongoing standard</option>
                      </select>
                      <select aria-label="When it applies" className="h-10 rounded-md border bg-background px-3 text-sm" value={item.timing} onChange={(e) => updateProgrammeDraft({ criteria: criteria.map((x, i) => i === index ? { ...x, timing: e.target.value as Criterion['timing'] } : x) })}>
                        <option value="APPLICATION">During application</option><option value="BEFORE_FIRST_ORDER">Before first order</option><option value="ONGOING">While partnered</option>
                      </select>
                    </div>
                  </div>
                ))}
                {criteria.length === 0 ? <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Add at least one required standard before publishing.</p> : null}
              </div>
            </section>

            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-lg font-semibold">Products you supply</h2><p className="mt-1 text-sm text-muted-foreground">Choose products retailers can request. Your agreed prices stay private until you approve a connection.</p></div>
                <Button type="button" size="sm" variant="outline" onClick={() => setShowAddSupplierProduct((shown) => !shown)}><Plus className="mr-1 size-4" aria-hidden />Add a product</Button>
              </div>
              {showAddSupplierProduct ? (
                <div className="mt-4 space-y-3 rounded-xl border bg-secondary/20 p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><Label htmlFor="supplier-product-title">Product name</Label><Input id="supplier-product-title" value={newProductTitle} maxLength={120} onChange={(e) => setNewProductTitle(e.target.value)} placeholder="e.g. Cooking oil" /></div>
                    <div className="space-y-1"><Label htmlFor="supplier-product-category">Category</Label><Input id="supplier-product-category" value={newProductCategory} maxLength={80} onChange={(e) => setNewProductCategory(e.target.value)} placeholder="e.g. Food and groceries" /></div>
                    <div className="space-y-1"><Label htmlFor="supplier-product-unit">Supply unit</Label><Input id="supplier-product-unit" value={newProductUnit} maxLength={40} onChange={(e) => setNewProductUnit(e.target.value)} placeholder="e.g. carton, sack, bale" required /></div>
                    <div className="space-y-1"><Label htmlFor="supplier-product-description">Description (optional)</Label><Input id="supplier-product-description" value={newProductDescription} maxLength={500} onChange={(e) => setNewProductDescription(e.target.value)} placeholder="Size, brand or product details" /></div>
                  </div>
                  <div className="space-y-2"><Label>Product photos (optional)</Label><PhotoPicker value={newProductPhotos} onChange={setNewProductPhotos} max={4} label="Add up to 4 real product photos for retailer previews." /></div>
                  <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={newProductPreview} onChange={(e) => setNewProductPreview(e.target.checked)} /><span>Show a product preview to retailers before they connect. Prices remain private.</span></label>
                  <div className="flex gap-2"><Button type="button" size="sm" disabled={createSupplierProduct.isPending || newProductTitle.trim().length < 2 || !newProductCategory.trim() || !newProductUnit.trim()} onClick={() => createSupplierProduct.mutate()}>{createSupplierProduct.isPending ? 'Adding…' : 'Add product'}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setShowAddSupplierProduct(false)}>Cancel</Button></div>
                </div>
              ) : null}
              <div className="mt-4 divide-y divide-border/70">
                {availableProducts.map((listing) => {
                  const product = products[listing.id]
                  return (
                    <div key={listing.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start">
                      <label className="flex min-w-0 flex-1 items-start gap-3 text-sm">
                        <input type="checkbox" className="mt-1 size-4 accent-primary" checked={Boolean(product)} onChange={(e) => {
                          const next = { ...products }
                          if (e.target.checked) next[listing.id] = { listingId: listing.id, wholesalePrice: 0, minimumQuantity: 1, packIncrement: 1, unit: listing.unit }
                          else delete next[listing.id]
                          updateProgrammeDraft({ products: next })
                        }} />
                        <span className="min-w-0"><span className="block font-medium">{listing.title}</span><span className="block text-xs text-muted-foreground">{listing.category}</span></span>
                      </label>
                      {product ? <div className="space-y-2 sm:w-[430px]"><div className="grid grid-cols-4 gap-2">
                        <div><Label className="text-[11px]" htmlFor={'unit-' + listing.id}>Supply unit</Label><Input id={'unit-' + listing.id} value={product.unit ?? ''} maxLength={40} onChange={(e) => updateProduct(listing, 'unit', e.target.value)} placeholder="piece, carton…" /></div>
                        <div><Label className="text-[11px]" htmlFor={'price-' + listing.id}>Price (UGX)</Label><Input id={'price-' + listing.id} type="number" min="0.01" step="0.01" value={product.wholesalePrice} onChange={(e) => updateProduct(listing, 'wholesalePrice', Number(e.target.value))} /></div>
                        <div><Label className="text-[11px]" htmlFor={'min-' + listing.id}>Min. qty</Label><Input id={'min-' + listing.id} type="number" min="0.001" step="0.001" value={product.minimumQuantity} onChange={(e) => updateProduct(listing, 'minimumQuantity', Number(e.target.value))} /></div>
                        <div><Label className="text-[11px]" htmlFor={'pack-' + listing.id}>Pack of</Label><Input id={'pack-' + listing.id} type="number" min="0.001" step="0.001" value={product.packIncrement} onChange={(e) => updateProduct(listing, 'packIncrement', Number(e.target.value))} /></div>
                      </div><p className="text-[11px] text-muted-foreground">{listing.price === null ? 'No public retail price is required. Set the unit and supply price that retailers should agree to.' : 'Public retail price: ' + ugx(listing.price) + '. Your supply unit and price can be different.'}</p></div> : null}
                    </div>
                  )
                })}
                {availableProducts.length === 0 ? <p className="py-5 text-sm text-muted-foreground">Add a product you supply, or select one of your published products.</p> : null}
              </div>
            </section>
          </div>
          <aside className="space-y-4 xl:sticky xl:top-24">
            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <h2 className="font-semibold">Before you publish</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Retailers can discover your business and any product previews you choose to show. Your supplier prices remain private until you approve a partnership.</p>
              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Required standards</span><span className="font-medium">{criteria.filter((c) => c.importance === 'REQUIRED').length}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Products you supply</span><span className="font-medium">{Object.keys(products).length}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Opening minimum</span><span className="font-medium">{ugx(openingMinimum.trim() ? Number(openingMinimum) : null)}</span></div>
              </div>
              <div className="mt-5 grid gap-2">
                <Button disabled={saveProgramme.isPending} onClick={() => saveProgramme.mutate('DRAFT')}>{saveProgramme.isPending ? 'Saving…' : 'Save as draft'}</Button>
                <Button variant="outline" disabled={saveProgramme.isPending} onClick={() => saveProgramme.mutate('ACTIVE')}>{programmeStatus === 'ACTIVE' ? 'Update supplier offer' : 'Publish supplier offer'}</Button>
                {programme?.id && programmeStatus === 'ACTIVE' ? <Button variant="ghost" onClick={copyProgrammeLink}><Copy className="mr-2 size-4" aria-hidden />{copied ? 'Copied link' : 'Copy application link'}</Button> : null}
                {programme?.status === 'ACTIVE' ? <Button variant="ghost" disabled={saveProgramme.isPending} onClick={() => saveProgramme.mutate('PAUSED')}>Pause applications</Button> : null}
              </div>
            </section>
            <section className="rounded-2xl border bg-secondary/30 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold"><Handshake className="size-4 text-primary" aria-hidden /> Keep rewards separate</div>
              <p className="mt-2 text-sm text-muted-foreground">MVP referral rewards are a separate agreement. A person who introduces a retailer does not automatically receive purchasing access or authority to approve them.</p>
              <Button className="mt-3 w-full" variant="outline" onClick={() => navigate({ name: 'mvps' })}>Open MVP programme</Button>
            </section>
          </aside>
        </div>
      ) : null}

      {activeTab === 'applications' ? (
        <section className="grid items-start gap-4 lg:grid-cols-[minmax(260px,.75fr)_minmax(0,1.25fr)]">
          <div className="overflow-hidden rounded-2xl border bg-card">
            <div className="border-b p-4"><h2 className="font-semibold">Retailer applications</h2><p className="mt-1 text-xs text-muted-foreground">Private to your shop</p></div>
            <div className="divide-y divide-border/70">
              {incoming.map((item) => <button key={item.id} type="button" onClick={() => { setSelectedApplication(item.id); setReviewMessage(''); setReviewNote(''); setConditionalProducts(programme?.products.map((p) => p.listing.id) ?? []) }} className={'w-full px-4 py-3 text-left hover:bg-secondary/40 ' + (selectedApplication === item.id ? 'bg-secondary/50' : '')}>
                <span className="block truncate text-sm font-medium">{item.businessName}</span><span className="mt-1 block text-xs text-muted-foreground">{item.businessArea || 'Location not supplied'} · {statusLabel[item.status] ?? item.status}</span>
              </button>)}
              {incoming.length === 0 ? <p className="p-5 text-sm text-muted-foreground">Applications will appear here when retailers apply.</p> : null}
            </div>
          </div>
          <div className="rounded-2xl border bg-card p-4 sm:p-5">
            {selectedIncoming ? (
              <div className="space-y-4">
                <div><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Retailer application</p><h2 className="mt-1 text-xl font-semibold">{selectedIncoming.businessName}</h2><p className="mt-1 text-sm text-muted-foreground">{selectedIncoming.businessArea || 'Location not supplied'} · {selectedIncoming.businessPhone}</p></div>
                <div className="space-y-2 rounded-xl bg-secondary/35 p-3"><h3 className="text-sm font-semibold">Application answers</h3>
                  {selectedIncoming.answers.map((answer) => {
                    const criterion = programme?.criteria.find((item) => item.id === answer.criterionId)
                    return <div key={answer.criterionId} className="border-t border-border/60 pt-2"><p className="text-xs text-muted-foreground">{criterion?.title ?? 'Requirement'}</p><p className="text-sm">{answer.response}</p></div>
                  })}
                </div>
                {['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'].includes(selectedIncoming.status) ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5"><Label htmlFor="review-note">Private note (only your team can see it)</Label><Textarea id="review-note" rows={2} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} /></div>
                    {selectedIncoming.status === 'NEEDS_INFORMATION' ? <p className="text-sm text-muted-foreground">Waiting for the retailer to provide the requested information.</p> : (
                      <>
                        <Button variant="outline" disabled={decision.isPending || selectedIncoming.status === 'UNDER_REVIEW'} onClick={() => decision.mutate({ id: selectedIncoming.id, body: { action: 'MARK_UNDER_REVIEW', internalNote: reviewNote } })}>Mark under review</Button>
                        <div className="space-y-1.5"><Label htmlFor="request-information">Request more information</Label><Textarea id="request-information" rows={2} value={reviewMessage} onChange={(e) => setReviewMessage(e.target.value)} placeholder="Explain what is missing or needs clarification." /><Button variant="outline" disabled={decision.isPending || reviewMessage.trim().length < 6} onClick={() => decision.mutate({ id: selectedIncoming.id, body: { action: 'REQUEST_INFORMATION', message: reviewMessage, internalNote: reviewNote } })}>Request information</Button></div>
                        <div className="rounded-xl border p-3">
                          <h3 className="text-sm font-semibold">Approve retailer</h3><p className="mt-1 text-xs text-muted-foreground">Approval unlocks your active supplier products and their prices. Credit is not included.</p>
                          <Button className="mt-3" disabled={decision.isPending || !programme?.products.length} onClick={() => decision.mutate({ id: selectedIncoming.id, body: { action: 'APPROVE', internalNote: reviewNote } })}><Check className="mr-2 size-4" aria-hidden />Approve all products</Button>
                        </div>
                        <div className="rounded-xl border p-3">
                          <h3 className="text-sm font-semibold">Approve with conditions</h3><Textarea className="mt-2" rows={2} value={conditionalText} onChange={(e) => setConditionalText(e.target.value)} placeholder="Explain what the retailer must complete or maintain." />
                          <div className="mt-2 space-y-2">{(programme?.products ?? []).map((item) => <label key={item.listing.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={conditionalProducts.includes(item.listing.id)} onChange={(e) => setConditionalProducts((ids) => e.target.checked ? [...ids, item.listing.id] : ids.filter((id) => id !== item.listing.id))} />{item.listing.title}</label>)}</div>
                          <Button className="mt-3" variant="outline" disabled={decision.isPending || conditionalText.trim().length < 6 || conditionalProducts.length === 0} onClick={() => decision.mutate({ id: selectedIncoming.id, body: { action: 'APPROVE_WITH_CONDITIONS', conditionText: conditionalText, allowedProductIds: conditionalProducts, internalNote: reviewNote } })}>Approve selected products</Button>
                        </div>
                        <div className="space-y-1.5"><Label htmlFor="decline-message">Decline with explanation</Label><Textarea id="decline-message" rows={2} value={reviewMessage} onChange={(e) => setReviewMessage(e.target.value)} placeholder="Explain the decision clearly." /><Button variant="ghost" className="text-destructive" disabled={decision.isPending || reviewMessage.trim().length < 6} onClick={() => decision.mutate({ id: selectedIncoming.id, body: { action: 'DECLINE', message: reviewMessage, internalNote: reviewNote, reapplyAfterDays: 0 } })}>Decline application</Button></div>
                      </>
                    )}
                  </div>
                ) : <div className="rounded-xl bg-secondary/35 p-3 text-sm"><strong>{statusLabel[selectedIncoming.status] ?? selectedIncoming.status}.</strong> This application has received a final decision.</div>}
              </div>
            ) : <div className="py-12 text-center"><Users className="mx-auto size-7 text-muted-foreground" aria-hidden /><p className="mt-3 font-semibold">Select an application</p><p className="mt-1 text-sm text-muted-foreground">Review the retailer's details and decide what access to grant.</p></div>}
          </div>
        </section>
      ) : null}

      {activeTab === 'discover' ? (
        <section className="space-y-4">
          <div><h2 className="text-lg font-semibold">Find Suppliers</h2><p className="text-sm text-muted-foreground">Find businesses that supply retailers. Product details and prices are shared at the right stage.</p></div>
          <Input
            value={supplierSearch}
            onChange={(event) => setSupplierSearch(event.target.value)}
            placeholder="Search supplier, product or area"
            aria-label="Search suppliers by business, product or area"
            maxLength={100}
          />
          {matchingSuppliers.map((item) => (
            <article key={item.id} className="rounded-2xl border bg-card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-secondary">{item.supplier.photoUrl ? <img src={item.supplier.photoUrl} alt="" className="size-full object-cover" /> : <Store className="size-5 text-muted-foreground" aria-hidden />}</span>
                <div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{[item.supplier.area, item.supplier.county, item.serviceArea].filter(Boolean).join(' · ') || 'Uganda'}</p><h3 className="mt-0.5 font-semibold">{item.supplier.name}</h3><p className="text-sm text-muted-foreground">{item.title}</p></div>
                <Button size="sm" onClick={() => navigate({ name: 'retailer-programme', id: item.id })} >View supplier</Button>
              </div>
              {item.description ? <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{item.description}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">{item.products.map((product) => <span key={product.listingId} className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs">{product.photo ? <img src={product.photo} alt="" className="size-5 rounded-full object-cover" /> : null}{product.title}</span>)}</div>
              <p className="mt-3 text-xs text-muted-foreground">Opening minimum: {ugx(item.openingOrderMinimum)} · Supplier prices are shared privately.</p>
            </article>
          ))}
          {discoverQuery.isLoading ? <div className="space-y-3"><Skeleton className="h-36" /><Skeleton className="h-36" /></div> : null}
          {discoverQuery.isError ? <p className="rounded-xl border p-4 text-sm text-muted-foreground">Suppliers could not be loaded. Try again.</p> : null}
          {!discoverQuery.isLoading && !discoverQuery.isError && matchingSuppliers.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center"><Store className="mx-auto size-7 text-muted-foreground" aria-hidden /><p className="mt-3 font-semibold">{supplierSearch.trim() ? 'No matching suppliers' : 'No suppliers yet'}</p><p className="mt-1 text-sm text-muted-foreground">{supplierSearch.trim() ? 'Try a supplier name, product or another area.' : 'Suppliers appear here when they are ready to connect with retailers.'}</p>{supplierSearch.trim() ? <Button className="mt-3" variant="ghost" size="sm" onClick={() => setSupplierSearch('')}>Clear search</Button> : null}</div> : null}
        </section>
      ) : null}

      {activeTab === 'retailer' ? (
        <section className="space-y-3">
          <div><h2 className="text-lg font-semibold">My supplier connections</h2><p className="text-sm text-muted-foreground">Your applications and approved access from suppliers.</p></div>
          {acceptedSupplierCount > 0 ? (
            <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="supplier-restock-title">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-primary">NousResearch Hermes</p>
                  <h3 id="supplier-restock-title" className="mt-1 font-semibold">Restock from my suppliers</h3>
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Compare your tracked stock with products and terms from {acceptedSupplierCount} accepted supplier connection{acceptedSupplierCount === 1 ? '' : 's'}.</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={startSupplierRestock.isPending || Boolean(restockTask && !restockTaskTerminal && !restockNeedsStatusCheck) || Boolean(restockNeedsStatusCheck && supplierRestockQuery.isFetching)}
                  onClick={() => {
                    if (restockNeedsStatusCheck) {
                      void supplierRestockQuery.refetch()
                      return
                    }
                    startSupplierRestock.mutate()
                  }}
                >
                  {startSupplierRestock.isPending ? 'Starting review…' : restockNeedsStatusCheck ? 'Check review status' : restockTaskStatus === 'SUCCEEDED' ? 'Review again' : 'Review restocking'}
                </Button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Read-only review. It does not contact suppliers or place orders. Live stock availability and exact purchase quantities are not confirmed.</p>
              {restockTask ? (
                <div className="mt-4 rounded-xl bg-secondary/35 p-3" aria-live="polite">
                  {restockTimedOut ? (
                    <p className="text-sm text-muted-foreground">This review is taking longer than expected. Check its status when ready; no commerce records are changed by this task.</p>
                  ) : supplierRestockQuery.isLoading || ['QUEUED', 'RUNNING', 'SUBMITTED', 'VALIDATED'].includes(supplierRestockQuery.data?.task.status ?? 'QUEUED') ? (
                    <p className="text-sm text-muted-foreground">Hermes is reviewing your accepted supplier terms and recorded stock…</p>
                  ) : supplierRestockQuery.isError ? (
                    <p className="text-sm text-muted-foreground">The review status could not be retrieved. Your supplier and stock records have not been changed.</p>
                  ) : supplierRestockQuery.data?.task.status === 'SUCCEEDED' && supplierRestockQuery.data.task.result ? (
                    <>
                      <p className="text-sm font-medium">Review complete</p>
                      <p className="mt-1 text-sm leading-relaxed">{supplierRestockQuery.data.task.result.summary}</p>
                      {supplierRestockQuery.data.task.result.warnings.length > 0 ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{supplierRestockQuery.data.task.result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul> : null}
                    </>
                  ) : supplierRestockQuery.data?.task.status === 'REFUSED' ? (
                    <p className="text-sm text-muted-foreground">Hermes could not complete this review under the current permissions.</p>
                  ) : supplierRestockQuery.data?.task.status === 'FAILED' ? (
                    <p className="text-sm text-muted-foreground">Hermes encountered a temporary problem. It may retry this review; your supplier and stock records have not been changed.</p>
                  ) : supplierRestockQuery.data?.task.status === 'DEAD' ? (
                    <p className="text-sm text-muted-foreground">The review could not be completed after its allowed attempts. You can start a new review later. No supplier or stock records were changed.</p>
                  ) : supplierRestockQuery.data?.task.status === 'CANCELLED' ? (
                    <p className="text-sm text-muted-foreground">The review was cancelled. No supplier or stock records were changed.</p>
                  ) : (
                    <p className="text-sm text-muted-foreground">Waiting for Hermes to report the review status…</p>
                  )}
                </div>
              ) : null}
            </section>
          ) : null}
          {outgoing.map((item) => <RetailerRelationshipCard key={item.id} application={item} onUpdated={() => qc.invalidateQueries({ queryKey: ['retailer-applications', user?.id] })} />)}
          {outgoing.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center"><Store className="mx-auto size-7 text-muted-foreground" aria-hidden /><h3 className="mt-3 font-semibold">No supplier connections yet</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">When you connect with a supplier, your application and any approved product access will appear here.</p><Button className="mt-4" variant="outline" onClick={() => setTab('discover')}>Find Suppliers <ArrowRight className="ml-2 size-4" aria-hidden /></Button></div> : null}
        </section>
      ) : null}
    </div>
  )
}

function RetailerRelationshipCard({ application, onUpdated }: { application: RetailerApplication; onUpdated: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const existing = new Map((application.answers ?? []).map((item) => [item.criterionId, item.response]))
  const status = statusLabel[application.status] ?? application.status
  const informationRequest = application.status === 'NEEDS_INFORMATION'
  const pendingAcceptance = application.partnership?.status === 'PENDING_ACCEPTANCE'
  const preOrderOpen = Boolean(
    application.partnership &&
    ['ACTIVE', 'CONDITIONAL'].includes(application.partnership.status) &&
    !application.programme.preOrderReady &&
    application.programme.preOrderRequirements.length > 0
  )
  const editableCriteria = informationRequest
    ? application.programme.criteria.filter((item) => item.timing === 'APPLICATION')
    : application.programme.preOrderRequirements

  const acceptPartnership = async () => {
    if (!application.partnership?.termsVersion) return
    setBusy(true); setNotice('')
    try {
      await apiPost('/api/my/wholesale-partnerships/' + application.id + '/accept', {
        acceptTerms: true,
        termsVersion: application.partnership.termsVersion,
      })
      setNotice("You accepted the supplier's terms. Complete any required first-order standards before arranging your first order.")
      setTermsAccepted(false)
      onUpdated()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not accept this partnership.') }
    finally { setBusy(false) }
  }

  const sendInformation = async () => {
    setBusy(true); setNotice('')
    try {
      const payload = editableCriteria.map((item) => ({
        criterionId: item.id,
        response: answers[item.id] ?? ('response' in item ? item.response : existing.get(item.id) ?? ''),
      }))
      await apiPatch('/api/my/retailer-applications/' + application.id, { answers: payload })
      setNotice(informationRequest ? 'Your updated application has been sent.' : 'Your first-order requirements have been sent to the supplier.')
      setAnswers({})
      onUpdated()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not send your response.') }
    finally { setBusy(false) }
  }

  return (
    <article className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center overflow-hidden rounded-xl bg-secondary">{application.supplier.photoUrl ? <img src={application.supplier.photoUrl} alt="" className="size-full object-cover" /> : <Store className="size-5 text-muted-foreground" aria-hidden />}</span>
          <div><h3 className="font-semibold">{application.supplier.name}</h3><p className="text-xs text-muted-foreground">{application.programme.title} · {status}</p></div>
        </div>
        <span className="text-xs text-muted-foreground">{new Date(application.submittedAt).toLocaleDateString()}</span>
      </div>
      {application.informationRequest ? <div className="mt-4 rounded-xl bg-secondary/40 p-3"><p className="text-xs font-semibold">Information requested</p><p className="mt-1 text-sm">{application.informationRequest}</p></div> : null}

      {informationRequest || preOrderOpen ? (
        <div className="mt-4 space-y-3 rounded-xl border p-3">
          <div><p className="text-sm font-semibold">{informationRequest ? 'Update your application answers' : 'Before your first order'}</p><p className="mt-1 text-xs text-muted-foreground">{informationRequest ? 'The supplier has asked for more information. Review your previous answers and complete any required fields.' : 'Complete these retailer standards to unlock your agreed supplier prices.'}</p></div>
          {editableCriteria.map((item) => (
            <div key={item.id} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2"><Label htmlFor={application.id + item.id}>{item.title}</Label><span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{item.importance === 'REQUIRED' ? 'Required' : 'Preferred'}</span></div>
              {item.description ? <p className="text-xs text-muted-foreground">{item.description}</p> : null}
              <Textarea id={application.id + item.id} rows={2} value={answers[item.id] ?? ('response' in item ? item.response : existing.get(item.id) ?? '')} onChange={(e) => setAnswers((all) => ({ ...all, [item.id]: e.target.value }))} placeholder="Your answer" />
            </div>
          ))}
          <Button size="sm" disabled={busy || editableCriteria.some((item) => item.importance === 'REQUIRED' && !(answers[item.id] ?? ('response' in item ? item.response : existing.get(item.id) ?? '')).trim())} onClick={sendInformation}>{busy ? 'Sending…' : informationRequest ? 'Send updated information' : 'Complete first-order requirements'}</Button>
        </div>
      ) : null}

      {application.decisionReason ? <p className="mt-3 text-sm text-muted-foreground">{application.decisionReason}</p> : null}
      {pendingAcceptance && application.partnership ? (
        <section className="mt-4 space-y-3 rounded-xl border border-primary/30 bg-card p-4">
          <div>
            <h4 className="font-semibold">Supplier offer waiting for your acceptance</h4>
            <p className="mt-1 text-sm text-muted-foreground">The supplier has approved your application. Review the exact prices, quantities and prepaid arrangement before accepting. You are not committed until you confirm below.</p>
          </div>
          {application.partnership.conditionText ? <p className="rounded-lg bg-secondary/40 p-3 text-sm">{application.partnership.conditionText}</p> : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">First order minimum</p><p className="mt-1 font-semibold">{ugx(application.programme.openingOrderMinimum)}</p></div>
            <div className="rounded-lg bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">Reorder minimum</p><p className="mt-1 font-semibold">{ugx(application.programme.reorderOrderMinimum)}</p></div>
          </div>
          <div className="divide-y divide-border/70">
            {application.partnership.offeredProducts.map((product) => <div key={product.listingId} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary">{product.photos[0] ? <img src={product.photos[0]} alt="" className="size-full object-cover" /> : <Store className="size-5 text-muted-foreground" aria-hidden />}</span><div className="min-w-0"><p className="truncate text-sm font-medium">{product.title}</p>{product.description ? <p className="line-clamp-2 text-xs text-muted-foreground">{product.description}</p> : null}<p className="text-xs text-muted-foreground">{product.unit ? product.unit + ' · ' : ''}Minimum {product.minimumQuantity} · pack increment {product.packIncrement}</p></div></div><p className="shrink-0 font-semibold tabular-nums">{ugx(product.wholesalePrice)}</p></div>)}
          </div>
          <p className="text-xs text-muted-foreground">The supplier price and supply unit form part of the accepted terms. Payment is prepaid and arranged directly with the supplier. Mudaala does not collect or verify payment or arrange delivery. Your approved status: {application.partnership.proposedStatus === 'CONDITIONAL' ? 'conditional approval' : 'standard approval'}.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} /><span>I have reviewed and accept the listed supplier prices, minimum quantities, order minimums, any stated conditions and prepaid arrangement.</span></label>
          <Button size="sm" disabled={!termsAccepted || busy || !application.partnership.termsVersion || application.partnership.offeredProducts.length === 0} onClick={acceptPartnership}>{busy ? 'Accepting…' : 'Accept supplier connection'}</Button>
        </section>
      ) : null}
      {application.partnership ? (
        <div className="mt-4 space-y-3 border-t pt-4">
          <div className="flex items-center justify-between"><h4 className="font-semibold">Your supplier access</h4><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{statusLabel[application.partnership.status] ?? application.partnership.status}</span></div>
          {application.partnership.conditionText ? <p className="rounded-lg bg-secondary/40 p-3 text-sm">{application.partnership.conditionText}</p> : null}
          <div className="grid gap-2 sm:grid-cols-2"><div className="rounded-lg bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">Opening order</p><p className="mt-1 font-semibold">{ugx(application.programme.openingOrderMinimum)}</p></div><div className="rounded-lg bg-secondary/35 p-3"><p className="text-xs text-muted-foreground">Reorders</p><p className="mt-1 font-semibold">{ugx(application.programme.reorderOrderMinimum)}</p></div></div>
          {application.programme.criteria.some((item) => item.timing === 'ONGOING') ? <div className="rounded-xl bg-secondary/30 p-3"><p className="text-xs font-semibold">Ongoing retailer standards</p><ul className="mt-2 space-y-1">{application.programme.criteria.filter((item) => item.timing === 'ONGOING').map((item) => <li key={item.id} className="text-xs text-muted-foreground">{item.title}{item.description ? ' - ' + item.description : ''}</li>)}</ul></div> : null}
          {application.partnership.products.length > 0 ? (
            <div className="divide-y divide-border/70">{application.partnership.products.map((product) => <div key={product.listingId} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary">{product.photos[0] ? <img src={product.photos[0]} alt="" className="size-full object-cover" /> : <Store className="size-5 text-muted-foreground" aria-hidden />}</span><div className="min-w-0"><p className="truncate text-sm font-medium">{product.title}</p>{product.description ? <p className="line-clamp-2 text-xs text-muted-foreground">{product.description}</p> : null}<p className="text-xs text-muted-foreground">{product.unit ? product.unit + ' · ' : ''}Minimum {product.minimumQuantity} · pack increment {product.packIncrement}</p></div></div><p className="shrink-0 font-semibold tabular-nums">{ugx(product.wholesalePrice)}</p></div>)}</div>
          ) : <p className="rounded-lg bg-secondary/35 p-3 text-sm text-muted-foreground">{pendingAcceptance ? 'Review and accept the supplier offer above to activate your partnership.' : application.programme.preOrderReady ? 'Your supplier product list is currently unavailable. Contact the supplier.' : 'Your supplier prices are locked until required first-order standards are completed.'}</p>}
          <p className="text-xs text-muted-foreground">Payment is arranged directly with the supplier. Mudaala does not process this supply order.</p>
          <div className="flex flex-wrap gap-2">{application.supplier.phone ? <a className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-secondary" href={'tel:' + application.supplier.phone}>Call supplier</a> : null}{application.supplier.whatsapp ? <a className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-secondary" href={'https://wa.me/' + application.supplier.whatsapp.replace(/[^0-9]/g, '')} target="_blank" rel="noreferrer">Arrange first order on WhatsApp</a> : null}</div>
        </div>
      ) : null}
      {notice ? <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p> : null}
    </article>
  )
}
