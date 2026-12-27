'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, PackagePlus, PlusCircle, ShoppingBag, Warehouse } from 'lucide-react'
import { apiGet, apiPost, apiPatch } from '@/lib/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { EmptyState } from './empty-state'
import { SupplierRestockReviewPanel } from './supplier-restock-review-panel'
import { UNITS, unitLabel } from '@/lib/constants'
import { formatQuantity } from '@/lib/format'
import { roundLineTotalWhole, toScaledInteger } from '@/lib/exact-decimal'
import { isQuantityAllowedForUnit, quantityStepForUnit } from '@/lib/quantity-policy'
import QRCode from 'react-qr-code'

type Product = { id: string; name: string; sku: string | null; unit: string; currency: string; sellingPrice: number; costPrice: number | null; stockOnHand: number; reorderLevel: number; trackInventory: boolean; archived: boolean; listingId: string | null }
type ListingChoice = { id: string; title: string; type: 'OFFER' | 'REQUEST'; status: string; unit: string | null; currency: string }
type Sale = { id: string; status: string; channel: string; currency: string; soldAt: string; notes: string | null; enquiryId: string | null; attribution: string; buyerConfirmedAt: string | null; buyerConfirmationChannel: string | null; buyerConfirmationRequestChannel?: string | null; buyerConfirmationIdentity?: 'IDENTITY_LINKED' | 'UNLINKED' | null; buyerConfirmationStatus?: string; revenue: number; grossProfit: number | null; items: { productId: string; productName: string; quantity: number; returnableQuantity: number; unit: string; unitPrice: number }[] }
type Enquiry = { id: string; status: string; role: string; listing: { id: string; title: string }; lastMessageAt: string }
type StockMovement = { id: string; type: string; quantityDelta: number; note: string | null; createdAt: string; saleId: string | null }
type SalesPage = { sales: Sale[]; nextCursor: string | null }
type StockHistoryPage = { movements: StockMovement[]; nextCursor: string | null }
type BusinessAnalytics = { period: string; since: string; sales: { currency: string; completedSales: number; recordedRevenue: number; buyerConfirmedSales: number; buyerConfirmedRevenue: number; estimatedGrossProfit: number | null; saleLines: number; linesWithKnownCost: number; costCoverage: number | null }[]; listingViews: number; listingCount: number; engagement: { views: number; callClicks: number; whatsappClicks: number; shareClicks: number; contactClicks: number; topListings: { listingId: string; title: string; views: number; callClicks: number; whatsappClicks: number; shareClicks: number }[]; definitions: Record<string, string> }; shopEngagement: { views: number; callClicks: number; whatsappClicks: number; shareClicks: number; contactClicks: number }; activeBusinessProducts: number; inventoryTrackedProducts: number }
const ugx = (amount: number) => new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX', maximumFractionDigits: 0 }).format(amount)

function stockMovementLabel(type: string): string {
  switch (type) {
    case 'OPENING': return 'Opening stock'
    case 'RESTOCK': return 'Stock received'
    case 'RETURN': return 'Resalable customer return'
    case 'DAMAGE': return 'Damage or loss'
    case 'ADJUSTMENT': return 'Physical count adjustment'
    case 'CORRECTION': return 'Correction of earlier entry'
    case 'SALE': return 'Sale recorded'
    default: return type.replaceAll('_', ' ').toLowerCase()
  }
}

type SaleDraftLine = { key: string; productId: string; quantity: string; unitPrice: string }
type BuyerConfirmationRequest = { sent: boolean; ready?: boolean; channel: 'TELEGRAM' | 'SMS' | 'WEB' | 'QR'; url?: string; expiresAt: string }

export function BusinessRecordsPanel() {
  const qc = useQueryClient()
  const { user, isLoading: sessionLoading } = useSession()
  const { navigate, setAuthOpen } = useAppStore()
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [unit, setUnit] = useState('piece')
  const [price, setPrice] = useState('')
  const [cost, setCost] = useState('')
  const [opening, setOpening] = useState('0')
  const [reorderLevel, setReorderLevel] = useState('0')
  const [track, setTrack] = useState(true)
  const [saleLines, setSaleLines] = useState<SaleDraftLine[]>([{ key: 'sale-line-1', productId: '', quantity: '1', unitPrice: '' }])
  const [saleRequestKey, setSaleRequestKey] = useState('')
  const [voidSaleId, setVoidSaleId] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [channel, setChannel] = useState('IN_PERSON')
  const [saleEnquiryId, setSaleEnquiryId] = useState('')
  const [queueEnquiryIds, setQueueEnquiryIds] = useState<Record<string, string>>({})
  const [stockProductId, setStockProductId] = useState('')
  const [stockQty, setStockQty] = useState('')
  const [stockType, setStockType] = useState<'RESTOCK' | 'RETURN' | 'DAMAGE' | 'ADJUSTMENT' | 'CORRECTION'>('RESTOCK')
  const [stockReturnSaleId, setStockReturnSaleId] = useState('')
  const [stockDirection, setStockDirection] = useState<'ADD' | 'REMOVE'>('ADD')
  const [stockNote, setStockNote] = useState('')
  const [stockRequestKey, setStockRequestKey] = useState('')
  const [stockHistoryProductId, setStockHistoryProductId] = useState('')
  const [thresholdProductId, setThresholdProductId] = useState('')
  const [thresholdValue, setThresholdValue] = useState('0')
  const [showStockDetails, setShowStockDetails] = useState(false)
  const [linkingProductId, setLinkingProductId] = useState('')
  const [linkListingId, setLinkListingId] = useState('')
  const [error, setError] = useState('')
  const [buyerQr, setBuyerQr] = useState<{ saleId: string; url: string; expiresAt: string } | null>(null)

  const productsQuery = useQuery({ queryKey: ['business-products'], queryFn: () => apiGet<{ products: Product[] }>('/api/my/business-products'), enabled: Boolean(user), staleTime: 15000 })
  const listingsQuery = useQuery({ queryKey: ['my-listings'], queryFn: () => apiGet<{ listings: ListingChoice[] }>('/api/my/listings'), enabled: Boolean(user), staleTime: 30000 })
  const salesQuery = useInfiniteQuery({
    queryKey: ['business-sales'],
    enabled: Boolean(user),
    queryFn: ({ pageParam }) => apiGet<SalesPage>(`/api/my/sales?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 15000,
  })
  const unattributedSalesQuery = useInfiniteQuery({
    queryKey: ['business-unattributed-sales'],
    enabled: Boolean(user),
    queryFn: ({ pageParam }) => apiGet<SalesPage>(`/api/my/sales?limit=100&unattributed=true${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 15000,
  })
  const stockHistoryQuery = useInfiniteQuery({
    queryKey: ['business-stock-history', stockHistoryProductId],
    queryFn: ({ pageParam }) => apiGet<StockHistoryPage>(`/api/my/business-products/${encodeURIComponent(stockHistoryProductId)}/stock?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(user) && Boolean(stockHistoryProductId),
    staleTime: 15000,
  })
  const enquiriesQuery = useQuery({ queryKey: ['business-enquiries'], queryFn: () => apiGet<{ enquiries: Enquiry[] }>('/api/enquiries'), enabled: Boolean(user), staleTime: 15000 })
  const analyticsQuery = useQuery({ queryKey: ['business-analytics'], queryFn: () => apiGet<BusinessAnalytics>('/api/my/business-analytics?period=30d'), enabled: Boolean(user), staleTime: 30000 })
  const products = productsQuery.data?.products ?? []
  const active = useMemo(() => products.filter((p) => !p.archived), [products])
  const stockHistoryProduct = active.find((p) => p.id === stockHistoryProductId)
  const compatibleListingsFor = (product: Product) => (listingsQuery.data?.listings ?? []).filter((listing) => (
    listing.id === product.listingId
    || (listing.type === 'OFFER'
      && listing.status === 'ACTIVE'
      && listing.unit?.trim().toLocaleLowerCase() === product.unit.trim().toLocaleLowerCase()
      && listing.currency === product.currency)
  ))
  const saleEstimate = saleLines.reduce((sum, line) => {
    const product = active.find((item) => item.id === line.productId)
    const quantity = toScaledInteger(line.quantity, 3)
    const price = toScaledInteger(line.unitPrice.trim() ? line.unitPrice : product?.sellingPrice ?? 0, 0)
    if (quantity === null || price === null || (product && !isQuantityAllowedForUnit(line.quantity, product.unit))) return sum
    return sum + roundLineTotalWhole(quantity, price)
  }, BigInt(0))
  const updateSaleLine = (key: string, patch: Partial<SaleDraftLine>) => {
    setSaleLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))
    setSaleRequestKey('')
  }
  const lowStockProducts = useMemo(() => active.filter((p) => p.trackInventory && p.reorderLevel > 0 && p.stockOnHand <= p.reorderLevel), [active])
  const salesSummary = analyticsQuery.data?.sales.find((row) => row.currency === 'UGX')
  const merchantEnquiries = useMemo(
    () => (enquiriesQuery.data?.enquiries ?? []).filter((item) => item.role === 'MERCHANT'),
    [enquiriesQuery.data?.enquiries],
  )
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['business-products'] }), qc.invalidateQueries({ queryKey: ['business-sales'] }), qc.invalidateQueries({ queryKey: ['business-unattributed-sales'] }), qc.invalidateQueries({ queryKey: ['business-analytics'] })]) }

  const updateListingLink = useMutation({
    mutationFn: (input: { productId: string; listingId: string | null }) => apiPatch('/api/my/business-products/' + input.productId, { listingId: input.listingId }),
    onSuccess: async () => {
      setLinkingProductId('')
      setLinkListingId('')
      setError('')
      await refresh()
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not update public listing link'),
  })

  const createProduct = useMutation({
    mutationFn: () => apiPost<{ product: Product }>('/api/my/business-products', { name, sku: sku.trim() || null, unit, currency: 'UGX', sellingPrice: Number(price), costPrice: cost.trim() ? Number(cost) : null, openingStock: Number(opening), reorderLevel: Number(reorderLevel), trackInventory: track }),
    onSuccess: async ({ product }) => {
      setName(''); setSku(''); setPrice(''); setCost(''); setOpening('0'); setReorderLevel('0'); setShowStockDetails(false); setError('')
      await refresh()
      // The sale form reads from this query cache. Seed it with the product
      // returned by the successful create so it is selectable immediately,
      // even if a subsequent GET is briefly stale at the edge.
      qc.setQueryData<{ products: Product[] }>(['business-products'], (current) => ({
        products: [product, ...(current?.products ?? []).filter((item) => item.id !== product.id)],
      }))
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not save stock item'),
  })
  const recordSale = useMutation({
    mutationFn: (idempotencyKey: string) => {
      if (saleLines.length === 0 || saleLines.some((line) => !line.productId)) {
        throw new Error('Choose a stock item for every sale line')
      }
      for (const line of saleLines) {
        const product = active.find((item) => item.id === line.productId)
        if (!product || !isQuantityAllowedForUnit(line.quantity, product.unit)) {
          throw new Error('Enter a valid quantity for the selected product unit.')
        }
        if (toScaledInteger(line.unitPrice.trim() ? line.unitPrice : product.sellingPrice, 0) === null) {
          throw new Error('Selling prices must be whole Ugandan shillings.')
        }
      }
      const productIds = saleLines.map((line) => line.productId)
      if (new Set(productIds).size !== productIds.length) {
        throw new Error('Each stock item can appear only once in a sale. Increase its quantity on that line.')
      }
      return apiPost('/api/my/sales', {
        idempotencyKey,
        channel,
        enquiryId: saleEnquiryId || null,
        items: saleLines.map((line) => ({
          productId: line.productId,
          quantity: Number(line.quantity),
          ...(line.unitPrice.trim() ? { unitPrice: Number(line.unitPrice) } : {}),
        })),
      })
    },
    onSuccess: async () => {
      setSaleLines([{ key: crypto.randomUUID(), productId: '', quantity: '1', unitPrice: '' }])
      setSaleRequestKey('')
      setSaleEnquiryId('')
      setError('')
      await refresh()
      if (stockHistoryProductId) await qc.invalidateQueries({ queryKey: ['business-stock-history', stockHistoryProductId] })
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not record sale'),
  })
  const linkSaleEnquiry = useMutation({
    mutationFn: (input: { saleId: string; enquiryId: string }) => apiPost('/api/my/sales/' + input.saleId + '/enquiry', { enquiryId: input.enquiryId }),
    onSuccess: async (_result, input) => {
      setQueueEnquiryIds((current) => {
        const next = { ...current }
        delete next[input.saleId]
        return next
      })
      setError('')
      await refresh()
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not link enquiry'),
  })
  const adjustStock = useMutation({
    mutationFn: (input: { productId: string; idempotencyKey: string; quantity: number; note: string | null; type: typeof stockType; direction?: 'ADD' | 'REMOVE'; saleId?: string }) => apiPost('/api/my/business-products/' + input.productId + '/stock', { type: input.type, direction: input.direction, saleId: input.saleId, quantity: input.quantity, note: input.note, idempotencyKey: input.idempotencyKey }),
    onSuccess: async () => { setStockQty(''); setStockNote(''); setStockType('RESTOCK'); setStockDirection('ADD'); setStockReturnSaleId(''); setStockRequestKey(''); setError(''); await refresh(); if (stockHistoryProductId) await qc.invalidateQueries({ queryKey: ['business-stock-history', stockHistoryProductId] }) },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not record stock movement'),
  })
  const requestBuyerConfirmation = useMutation({
    mutationFn: (id: string) => apiPost<BuyerConfirmationRequest>('/api/my/sales/' + encodeURIComponent(id) + '/confirmation', {}),
    onSuccess: async (result, saleId) => {
      setError('')
      if (result.channel === 'QR' && result.url) setBuyerQr({ saleId, url: result.url, expiresAt: result.expiresAt })
      else setBuyerQr(null)
      await refresh()
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not contact the buyer'),
  })
  const voidSale = useMutation({
    mutationFn: (input: { id: string; reason: string }) => apiPost('/api/my/sales/' + input.id + '/void', { reason: input.reason }),
    onSuccess: async () => { setVoidSaleId(''); setVoidReason(''); setError(''); await refresh() },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not void sale'),
  })
  const updateThreshold = useMutation({
    mutationFn: () => apiPatch('/api/my/business-products/' + thresholdProductId, { reorderLevel: Number(thresholdValue) }),
    onSuccess: async () => { setThresholdProductId(''); setError(''); await refresh() },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not update low-stock alert'),
  })
  const archive = useMutation({
    mutationFn: (id: string) => apiPatch('/api/my/business-products/' + id, { archived: true }),
    onSuccess: refresh,
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not archive product'),
  })
  const submitProduct = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setError(''); createProduct.mutate() }
  const submitSale = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    if (saleLines.length === 0 || saleLines.some((line) => !line.productId || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) {
      setError('Choose a stock item and enter a valid quantity for every line.')
      return
    }
    if (new Set(saleLines.map((line) => line.productId)).size !== saleLines.length) {
      setError('Each stock item can appear only once. Combine its quantity on one line.')
      return
    }
    const key = saleRequestKey || crypto.randomUUID()
    setSaleRequestKey(key)
    recordSale.mutate(key)
  }
  const submitStock = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    if (stockType !== 'RESTOCK' && stockNote.trim().length < 3) {
      setError('Add a short reason for this stock movement so the history remains useful.')
      return
    }
    const idempotencyKey = stockRequestKey || crypto.randomUUID()
    setStockRequestKey(idempotencyKey)
    adjustStock.mutate({
      productId: stockProductId,
      idempotencyKey,
      quantity: Number(stockQty),
      note: stockNote.trim() || null,
      type: stockType,
      ...(stockType === 'RETURN' && stockReturnSaleId ? { saleId: stockReturnSaleId } : {}),
      ...(['ADJUSTMENT', 'CORRECTION'].includes(stockType) ? { direction: stockDirection } : {}),
    })
  }
  const submitVoid = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (voidReason.trim().length < 3) {
      setError('Add a short reason before voiding this sale.')
      return
    }
    voidSale.mutate({ id: voidSaleId, reason: voidReason.trim() })
  }
  const sales = salesQuery.data?.pages.flatMap((page) => page.sales) ?? []
  const unattributedSales = unattributedSalesQuery.data?.pages.flatMap((page) => page.sales) ?? []
  const stockMovements = stockHistoryQuery.data?.pages.flatMap((page) => page.movements) ?? []

  if (sessionLoading) return <section className="p-4 text-sm text-muted-foreground" role="status">Checking your session...</section>
  if (!user) return (
    <EmptyState
      title="Sign in to view Sales & stock"
      description="Your sales and stock records are available after you sign in to your business."
      action={<Button onClick={() => setAuthOpen(true)}>Sign in</Button>}
    />
  )

  return <section className="space-y-5" aria-labelledby="business-records-title">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-2">
        <Button type="button" variant="ghost" size="sm" className="-ml-2.5 w-fit" onClick={() => navigate({ name: 'business' })}>
          <ArrowLeft className="mr-1 size-4" aria-hidden /> Back to Overview
        </Button>
        <div><h1 id="business-records-title" className="text-2xl font-semibold tracking-tight">Sales & stock</h1><p className="mt-1 text-sm text-muted-foreground">Keep records for sales made through Mudaala, WhatsApp, phone or in person.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent" href="/api/my/business-export?type=products"><Download className="size-4" aria-hidden /> Stock items CSV</a>
        <a className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent" href="/api/my/business-export?type=sales"><Download className="size-4" aria-hidden /> Sales CSV</a>
        <a className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent" href="/api/my/business-export?type=stock"><Download className="size-4" aria-hidden /> Stock CSV</a>
      </div>
    </div>
    {error ? <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</div> : null}
    {(productsQuery.isError || salesQuery.isError || unattributedSalesQuery.isError || enquiriesQuery.isError || analyticsQuery.isError) ? <div role="alert" className="rounded-md border p-3 text-sm">Some records could not be loaded. <Button variant="link" onClick={() => { void productsQuery.refetch(); void salesQuery.refetch(); void unattributedSalesQuery.refetch(); void enquiriesQuery.refetch(); void analyticsQuery.refetch() }}>Retry</Button></div> : null}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Business performance for the last 30 days">
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Recorded revenue · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{ugx(salesSummary?.recordedRevenue ?? 0)}</p><p className="mt-1 text-xs text-muted-foreground">Completed sales you recorded</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Buyer-confirmed revenue · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{ugx(salesSummary?.buyerConfirmedRevenue ?? 0)}</p><p className="mt-1 text-xs text-muted-foreground">{salesSummary?.buyerConfirmedSales ?? 0} buyer-confirmed trades · not payment verification</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Completed sales · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{salesSummary?.completedSales ?? 0}</p><p className="mt-1 text-xs text-muted-foreground">Voided records excluded</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Estimated gross profit</p><p className="mt-1 text-2xl font-bold tabular-nums">{salesSummary?.estimatedGrossProfit == null ? 'Unknown' : ugx(salesSummary.estimatedGrossProfit)}</p><p className="mt-1 text-xs text-muted-foreground">{salesSummary && salesSummary.costCoverage !== null ? Math.round(salesSummary.costCoverage * 100) + '% of sale lines have cost data' : 'Add product costs to estimate profit'}</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Listing views · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.engagement.views ?? 0).toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">Page loads, not unique people reached</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Call clicks · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.engagement.callClicks ?? 0).toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">Call-link taps, not connected calls</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">WhatsApp clicks · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.engagement.whatsappClicks ?? 0).toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">Taps, not confirmed messages</p></CardContent></Card>
      <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">Share clicks · 30 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.engagement.shareClicks ?? 0).toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">Share actions, not delivered links</p></CardContent></Card>
    </div>

    <Card>
      <CardHeader>
        <CardTitle>Products getting attention · 30 days</CardTitle>
        <p className="text-sm text-muted-foreground">Ranked by recorded product-page views. Clicks show interest, not sales.</p>
      </CardHeader>
      <CardContent>
        {(analyticsQuery.data?.engagement.topListings ?? []).length === 0 ? (
          <p className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">No listing engagement has been recorded in this period yet. Public views and Call, WhatsApp and share taps will appear here as customers interact with your listings.</p>
        ) : (
          <div className="divide-y">
            {analyticsQuery.data!.engagement.topListings.map((item) => (
              <div key={item.listingId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.title}</p><p className="text-xs text-muted-foreground">{item.views.toLocaleString()} views</p></div>
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground"><span>Call: {item.callClicks}</span><span>WhatsApp: {item.whatsappClicks}</span><span>Shares: {item.shareClicks}</span></div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Mudaala counts button taps and page loads. It does not claim unique reach, completed calls/messages, or sales from these events.</p>
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Shop page performance · 30 days</CardTitle><p className="text-sm text-muted-foreground">See how often customers open your shop and use its contact or sharing actions.</p></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-3">
        <div><p className="text-sm text-muted-foreground">Shop views</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.shopEngagement.views ?? 0).toLocaleString()}</p><p className="text-xs text-muted-foreground">Page loads, not unique people</p></div>
        <div><p className="text-sm text-muted-foreground">Contact clicks</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.shopEngagement.contactClicks ?? 0).toLocaleString()}</p><p className="text-xs text-muted-foreground">Call + WhatsApp taps</p></div>
        <div><p className="text-sm text-muted-foreground">Share clicks</p><p className="mt-1 text-2xl font-bold tabular-nums">{(analyticsQuery.data?.shopEngagement.shareClicks ?? 0).toLocaleString()}</p><p className="text-xs text-muted-foreground">Actions, not delivered links</p></div>
      </CardContent>
    </Card>

    <div className="grid gap-4 xl:grid-cols-2">
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><PackagePlus className="size-5" aria-hidden /> Add a stock item</CardTitle></CardHeader><CardContent>
        <form className="space-y-3" onSubmit={submitProduct}>
          <div className="space-y-1.5"><Label htmlFor="business-product-name">Stock item name</Label><Input id="business-product-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required placeholder="e.g. Blue school shirt" /></div>
          <div className="space-y-1.5"><Label htmlFor="business-product-unit">Unit of sale / stock</Label><Input id="business-product-unit" list="business-product-unit-options" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={24} autoComplete="off" required placeholder="e.g. pair, kg, tray, metre" /><datalist id="business-product-unit-options">{UNITS.map((option) => <option key={option.key} value={option.key} />)}</datalist><p className="text-xs text-muted-foreground">One unit is what you price, restock and record as sold. You can also type your own.</p></div>
          <div className="space-y-1.5"><Label htmlFor="business-product-price">Selling price (UGX) per {unitLabel(unit)}</Label><Input id="business-product-price" type="number" inputMode="numeric" min="0" step="1" value={price} onChange={(e) => setPrice(e.target.value)} required /></div>
          <button type="button" className="text-left text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" aria-expanded={showStockDetails} aria-controls="business-stock-details" onClick={() => setShowStockDetails((open) => !open)}>{showStockDetails ? 'Hide extra stock details' : 'Add SKU, cost or starting stock'}</button>
          {showStockDetails ? (
            <div id="business-stock-details" className="space-y-3 rounded-md border border-dashed p-3">
              <div className="space-y-1.5"><Label htmlFor="business-product-sku">SKU (optional)</Label><Input id="business-product-sku" value={sku} onChange={(e) => setSku(e.target.value)} maxLength={60} autoComplete="off" /></div>
              <div className="space-y-1.5"><Label htmlFor="business-product-cost">Cost per {unitLabel(unit)} (optional)</Label><Input id="business-product-cost" type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Leave blank if unknown" /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="business-product-opening">Starting quantity ({unitLabel(unit)})</Label><Input id="business-product-opening" type="number" inputMode="decimal" min="0" step={quantityStepForUnit(unit)} value={opening} onChange={(e) => setOpening(e.target.value)} required /></div>
                <div className="space-y-1.5"><Label htmlFor="business-product-reorder">Low-stock alert at or below ({unitLabel(unit)})</Label><Input id="business-product-reorder" type="number" inputMode="decimal" min="0" step={quantityStepForUnit(unit)} value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} required /><p className="text-xs text-muted-foreground">Enter 0 to turn the alert off.</p></div>
              </div>
            </div>
          ) : null}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} className="mt-1" /> Track stock and prevent recorded sales from taking stock below zero.</label>
          <Button type="submit" disabled={createProduct.isPending} className="w-full"><PlusCircle className="mr-2 size-4" aria-hidden />{createProduct.isPending ? 'Saving product…' : 'Save stock item'}</Button>
        </form>
      </CardContent></Card>

      <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShoppingBag className="size-5" aria-hidden /> Record a sale</CardTitle></CardHeader><CardContent>
        {active.length === 0 ? <p className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">Add a stock item first, then record a completed sale from any channel.</p> : <form className="space-y-3" onSubmit={submitSale}>
          <div className="space-y-2">
            {saleLines.map((line, index) => {
              const chosen = active.find((item) => item.id === line.productId)
              const selectedElsewhere = new Set(saleLines.filter((other) => other.key !== line.key).map((other) => other.productId))
              const lineQuantity = toScaledInteger(line.quantity, 3)
              const linePrice = toScaledInteger(line.unitPrice.trim() ? line.unitPrice : chosen?.sellingPrice ?? 0, 0)
              const lineTotal = lineQuantity === null || linePrice === null || (chosen && !isQuantityAllowedForUnit(line.quantity, chosen.unit))
                ? 0
                : Number(roundLineTotalWhole(lineQuantity, linePrice))
              return (
                <div key={line.key} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(90px,0.7fr)_minmax(115px,0.9fr)_auto] sm:items-end">
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor={'business-sale-product-' + line.key}>Stock item {index + 1}</Label>
                    <select id={'business-sale-product-' + line.key} value={line.productId} onChange={(e) => updateSaleLine(line.key, { productId: e.target.value })} className="flex h-10 w-full min-w-0 rounded-md border bg-background px-3 text-sm">
                      <option value="">Choose stock item…</option>
                      {active.map((item) => <option key={item.id} value={item.id} disabled={selectedElsewhere.has(item.id)}>{item.name} · {ugx(item.sellingPrice)}</option>)}
                    </select>
                    {chosen ? <p className="text-xs text-muted-foreground">{chosen.trackInventory ? formatQuantity(chosen.stockOnHand, chosen.unit) + ' available' : 'Stock not tracked'}</p> : null}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor={'business-sale-quantity-' + line.key}>Quantity ({chosen ? unitLabel(chosen.unit) : 'unit'})</Label>
                    <Input id={'business-sale-quantity-' + line.key} type="number" min={chosen ? quantityStepForUnit(chosen.unit) : '1'} step={chosen ? quantityStepForUnit(chosen.unit) : '1'} value={line.quantity} onChange={(e) => updateSaleLine(line.key, { quantity: e.target.value })} required />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor={'business-sale-price-' + line.key}>Unit price (UGX)</Label>
                    <Input id={'business-sale-price-' + line.key} type="number" min="0" step="1" value={line.unitPrice} onChange={(e) => updateSaleLine(line.key, { unitPrice: e.target.value })} placeholder={chosen ? String(chosen.sellingPrice) : 'Use product price'} />
                    <p className="text-xs text-muted-foreground">Line: {ugx(Number.isFinite(lineTotal) ? lineTotal : 0)}</p>
                  </div>
                  <div className="flex justify-end">
                    {saleLines.length > 1 ? <Button type="button" variant="ghost" size="sm" onClick={() => { setSaleLines((current) => current.filter((item) => item.key !== line.key)); setSaleRequestKey('') }}>Remove</Button> : null}
                  </div>
                </div>
              )
            })}
            {saleLines.length < 50 ? <Button type="button" variant="outline" size="sm" onClick={() => { setSaleLines((current) => [...current, { key: crypto.randomUUID(), productId: '', quantity: '1', unitPrice: '' }]); setSaleRequestKey('') }}><PlusCircle className="mr-2 size-4" aria-hidden />Add another item</Button> : null}
            <p className="text-sm font-semibold tabular-nums">Estimated sale total: {ugx(Number(saleEstimate))}</p>
          </div>
          <div className="space-y-1.5"><Label htmlFor="business-sale-enquiry">Mudaala enquiry (optional)</Label><select id="business-sale-enquiry" value={saleEnquiryId} onChange={(e) => { setSaleEnquiryId(e.target.value); setSaleRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">No linked enquiry · record as unattributed</option>{merchantEnquiries.map((item) => <option key={item.id} value={item.id}>{item.listing.title} · {new Date(item.lastMessageAt).toLocaleDateString()}</option>)}</select><p className="text-xs text-muted-foreground">Link the conversation that led to this sale. The payment channel is recorded separately.</p></div>
          <div className="space-y-1.5"><Label htmlFor="business-sale-channel">How was the sale completed?</Label><select id="business-sale-channel" value={channel} onChange={(e) => { setChannel(e.target.value); setSaleRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="IN_PERSON">In person / at the shop</option><option value="WHATSAPP">WhatsApp</option><option value="PHONE">Phone call</option><option value="OTHER">Other / not specified</option></select></div>
          <Button type="submit" disabled={recordSale.isPending || active.length === 0} className="w-full"><ShoppingBag className="mr-2 size-4" aria-hidden />{recordSale.isPending ? 'Recording sale…' : 'Record completed sale'}</Button><p className="text-xs text-muted-foreground">One sale can contain several items. Stock decreases only for items with tracking enabled. This records your business book; it does not claim Mudaala processed payment.</p>
        </form>}
      </CardContent></Card>
    </div>

    <SupplierRestockReviewPanel products={active} />

    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Warehouse className="size-5" aria-hidden /> Stock on hand</CardTitle></CardHeader><CardContent className="space-y-4">
      {lowStockProducts.length > 0 ? <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3"><p className="text-sm font-semibold">Low stock needs attention</p><ul className="mt-1 space-y-1 text-sm">{lowStockProducts.map((p) => <li key={p.id}>{p.name}: {formatQuantity(p.stockOnHand, p.unit)} left (alert at {formatQuantity(p.reorderLevel, p.unit)})</li>)}</ul></div> : null}
      {productsQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading products…</p> : active.length === 0 ? <p className="text-sm text-muted-foreground">Saved products and recorded stock appear here.</p> : <>
        <div className="divide-y">{active.map((p) => <div key={p.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.sku ? 'SKU ' + p.sku + ' · ' : ''}{ugx(p.sellingPrice)} per {unitLabel(p.unit)}{p.costPrice === null ? ' · Cost unknown' : ' · Cost ' + ugx(p.costPrice)}</p></div>
            <div className="text-right"><p className="text-sm font-semibold tabular-nums">{p.trackInventory ? formatQuantity(p.stockOnHand, p.unit) : 'Not tracked'}</p><p className="text-xs text-muted-foreground">{p.trackInventory ? p.unit : 'Inventory'}</p></div>
            <Button variant="outline" size="sm" onClick={() => { setStockProductId(p.id); setStockQty(''); setStockNote(''); setStockType('RESTOCK'); setStockDirection('ADD'); setStockReturnSaleId(''); setStockRequestKey('') }}>Adjust stock</Button>
            <Button variant="outline" size="sm" onClick={() => setStockHistoryProductId((current) => current === p.id ? '' : p.id)}>History</Button>
            <Button variant="outline" size="sm" onClick={() => { setThresholdProductId(p.id); setThresholdValue(String(p.reorderLevel)) }}>Alert level</Button>
            <Button variant="ghost" size="sm" disabled={archive.isPending} onClick={() => archive.mutate(p.id)}>Archive</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              {p.listingId
                ? 'Linked to ' + (listingsQuery.data?.listings.find((listing) => listing.id === p.listingId)?.title ?? 'a public listing')
                : 'No public listing linked'}
            </span>
            {listingsQuery.isError ? <Button type="button" variant="outline" size="sm" onClick={() => void listingsQuery.refetch()} disabled={listingsQuery.isFetching}>Retry listings</Button> : (
              <Button type="button" variant="outline" size="sm" onClick={() => { setLinkingProductId((current) => current === p.id ? '' : p.id); setLinkListingId(p.listingId ?? '') }} disabled={listingsQuery.isLoading}>
                {p.listingId ? 'Change listing link' : 'Link public listing'}
              </Button>
            )}
          </div>
          {linkingProductId === p.id ? (
            <form className="grid gap-2 rounded-md border border-dashed p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]" onSubmit={(event) => { event.preventDefault(); updateListingLink.mutate({ productId: p.id, listingId: linkListingId || null }) }}>
              <div className="space-y-1">
                <Label htmlFor={'business-product-listing-' + p.id}>Your active listing · same unit and currency</Label>
                <select id={'business-product-listing-' + p.id} value={linkListingId} onChange={(event) => setLinkListingId(event.target.value)} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm">
                  <option value="">No linked listing</option>
                  {compatibleListingsFor(p).map((listing) => <option key={listing.id} value={listing.id}>{listing.title}{listing.id === p.listingId && listing.status !== 'ACTIVE' ? ' · no longer active' : ''}</option>)}
                </select>
                <p className="text-xs text-muted-foreground">This only links the records. It does not copy price, stock, sales or availability in either direction.</p>
              </div>
              <Button type="submit" size="sm" disabled={updateListingLink.isPending || linkListingId === (p.listingId ?? '')}>{updateListingLink.isPending ? 'Saving…' : 'Save link'}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setLinkingProductId('')}>Cancel</Button>
            </form>
          ) : null}
        </div>)}</div>
        {stockHistoryProductId ? <div className="space-y-2 rounded-md border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">Stock history · {stockHistoryProduct?.name ?? 'Product'}</p><Button type="button" size="sm" variant="ghost" onClick={() => setStockHistoryProductId('')}>Close</Button></div>{stockHistoryQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading stock history…</p> : stockHistoryQuery.isError ? <p className="text-sm text-muted-foreground">Stock history could not be loaded. <Button type="button" size="sm" variant="link" onClick={() => void stockHistoryQuery.refetch()}>Retry</Button></p> : stockMovements.length === 0 ? <p className="text-sm text-muted-foreground">No stock movements recorded yet.</p> : <div className="divide-y">{stockMovements.map((movement) => <div key={movement.id} className="flex flex-wrap items-start justify-between gap-2 py-2"><div><p className="text-sm font-medium">{stockMovementLabel(movement.type)}</p><p className="text-xs text-muted-foreground">{movement.note || 'No note'} · {new Date(movement.createdAt).toLocaleString()}</p></div><p className="text-sm font-semibold tabular-nums">{movement.quantityDelta > 0 ? '+' : movement.quantityDelta < 0 ? '−' : ''}{formatQuantity(Math.abs(movement.quantityDelta), stockHistoryProduct?.unit ?? 'piece')}</p></div>)}</div>}{stockHistoryQuery.hasNextPage ? <Button type="button" size="sm" variant="outline" onClick={() => void stockHistoryQuery.fetchNextPage()} disabled={stockHistoryQuery.isFetchingNextPage}>{stockHistoryQuery.isFetchingNextPage ? 'Loading…' : 'Load older stock movements'}</Button> : null}</div> : null}
        {thresholdProductId ? <form className="grid gap-3 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]" onSubmit={(e) => { e.preventDefault(); updateThreshold.mutate() }}><div className="space-y-1.5"><Label htmlFor="business-threshold-product">Stock item</Label><select id="business-threshold-product" value={thresholdProductId} onChange={(e) => { setThresholdProductId(e.target.value); setThresholdValue(String(active.find((p) => p.id === e.target.value)?.reorderLevel ?? 0)) }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm">{active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div><div className="space-y-1.5"><Label htmlFor="business-threshold-value">Alert when stock is at or below</Label><Input id="business-threshold-value" type="number" min="0" step={quantityStepForUnit(active.find((item) => item.id === thresholdProductId)?.unit)} value={thresholdValue} onChange={(e) => setThresholdValue(e.target.value)} required /></div><div className="flex items-end gap-2"><Button type="submit" disabled={updateThreshold.isPending}>{updateThreshold.isPending ? 'Saving…' : 'Save alert'}</Button><Button type="button" variant="ghost" onClick={() => setThresholdProductId('')}>Cancel</Button></div></form> : null}
        {stockProductId ? <form className="grid gap-3 rounded-md border p-3 sm:grid-cols-2" onSubmit={submitStock}>
          <div className="space-y-1.5"><Label htmlFor="business-restock-product">Stock item</Label><select id="business-restock-product" value={stockProductId} onChange={(e) => { setStockProductId(e.target.value); setStockQty(''); setStockNote(''); setStockReturnSaleId(''); setStockRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm">{active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="space-y-1.5"><Label htmlFor="business-stock-movement-type">What happened?</Label><select id="business-stock-movement-type" value={stockType} onChange={(e) => { setStockType(e.target.value as typeof stockType); setStockQty(''); setStockNote(''); setStockReturnSaleId(''); setStockRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="RESTOCK">Stock received</option><option value="RETURN">Resalable customer return</option><option value="DAMAGE">Damage or loss</option><option value="ADJUSTMENT">Physical count adjustment</option><option value="CORRECTION">Correct an earlier entry</option></select></div>
          {['ADJUSTMENT', 'CORRECTION'].includes(stockType) ? <div className="space-y-1.5"><Label htmlFor="business-stock-direction">Quantity change</Label><select id="business-stock-direction" value={stockDirection} onChange={(e) => { setStockDirection(e.target.value as typeof stockDirection); setStockRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="ADD">Add to recorded stock</option><option value="REMOVE">Remove from recorded stock</option></select></div> : null}
          {stockType === 'RETURN' ? <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="business-stock-return-sale">Original Mudaala sale (optional)</Label><select id="business-stock-return-sale" value={stockReturnSaleId} onChange={(e) => { setStockReturnSaleId(e.target.value); setStockRequestKey('') }} className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Off-platform sale (not recorded in Mudaala)</option>{sales.filter((sale) => sale.status === 'COMPLETED' && sale.items.some((item) => item.productId === stockProductId && item.returnableQuantity > 0)).map((sale) => <option key={sale.id} value={sale.id}>{new Date(sale.soldAt).toLocaleDateString()} · {sale.items.filter((item) => item.productId === stockProductId && item.returnableQuantity > 0).map((item) => formatQuantity(item.returnableQuantity, item.unit) + ' returnable · ' + item.productName).join(', ')} · {ugx(sale.revenue)}</option>)}</select>{salesQuery.hasNextPage ? <Button type="button" size="sm" variant="outline" onClick={() => void salesQuery.fetchNextPage()} disabled={salesQuery.isFetchingNextPage}>{salesQuery.isFetchingNextPage ? 'Loading sales…' : 'Load older Mudaala sales'}</Button> : null}<p className="text-xs text-muted-foreground">Link a completed Mudaala sale only when it reduced tracked stock. The remaining returnable quantity is shown above. For an untracked Mudaala sale, check the physical quantity and use a count adjustment. Unlinked returns are for off-platform sales.</p></div> : null}
          <div className="space-y-1.5"><Label htmlFor="business-restock-qty">Quantity ({unitLabel(active.find((p) => p.id === stockProductId)?.unit ?? 'piece')})</Label><Input id="business-restock-qty" type="number" min={quantityStepForUnit(active.find((item) => item.id === stockProductId)?.unit)} step={quantityStepForUnit(active.find((item) => item.id === stockProductId)?.unit)} value={stockQty} onChange={(e) => { setStockQty(e.target.value); setStockRequestKey('') }} required /><p className="text-xs text-muted-foreground">{stockType === 'RESTOCK' ? 'Received from a supplier or another source.' : stockType === 'RETURN' ? 'Only add units that are safe to sell again.' : stockType === 'DAMAGE' ? 'Damaged, expired or missing units are removed.' : stockType === 'ADJUSTMENT' ? 'Use this to bring the record in line with a physical count.' : 'Use this to correct an earlier recording mistake; keep the original entry in history.'}</p></div>
          <div className="space-y-1.5"><Label htmlFor="business-restock-note">{stockType === 'RESTOCK' ? 'Note (optional)' : 'Reason (required)'}</Label><Input id="business-restock-note" value={stockNote} onChange={(e) => { setStockNote(e.target.value); setStockRequestKey('') }} maxLength={300} required={stockType !== 'RESTOCK'} placeholder={stockType === 'RESTOCK' ? 'Supplier or delivery note' : 'Explain what happened'} /></div>
          <div className="flex items-end gap-2 sm:col-span-2"><Button type="submit" disabled={adjustStock.isPending}>{adjustStock.isPending ? 'Saving…' : 'Save stock movement'}</Button><Button type="button" variant="ghost" onClick={() => { setStockProductId(''); setStockQty(''); setStockNote(''); setStockType('RESTOCK'); setStockDirection('ADD'); setStockReturnSaleId(''); setStockRequestKey('') }}>Cancel</Button></div>
        </form> : null}
      </>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Sales waiting for enquiry attribution</CardTitle><p className="text-sm text-muted-foreground">These sales are already recorded. Link the Mudaala conversation when one exists; this does not change the payment channel or stock history.</p></CardHeader><CardContent>
      {unattributedSalesQuery.isLoading ? <p className="text-sm text-muted-foreground">Checking unattributed sales…</p> : unattributedSales.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No completed sales are waiting for attribution.</p> : <div className="divide-y">
        {unattributedSales.map((sale) => <div key={sale.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">{sale.items.map((item) => (formatQuantity(item.quantity, item.unit) ?? item.quantity + ' ' + item.unit) + ' · ' + item.productName).join(', ')}</p><p className="text-xs text-muted-foreground">{new Date(sale.soldAt).toLocaleString()} · {sale.channel.replace('_', ' ').toLowerCase()} · {ugx(sale.revenue)}</p></div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-72 sm:flex-row">
            <select aria-label={'Choose enquiry for sale ' + sale.id} value={queueEnquiryIds[sale.id] ?? ''} onChange={(e) => setQueueEnquiryIds((current) => ({ ...current, [sale.id]: e.target.value }))} className="flex h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" disabled={merchantEnquiries.length === 0}>
              <option value="">Choose enquiry…</option>
              {merchantEnquiries.map((item) => <option key={item.id} value={item.id}>{item.listing.title}</option>)}
            </select>
            <Button type="button" variant="outline" disabled={!queueEnquiryIds[sale.id] || linkSaleEnquiry.isPending} onClick={() => linkSaleEnquiry.mutate({ saleId: sale.id, enquiryId: queueEnquiryIds[sale.id]! })}>{linkSaleEnquiry.isPending ? 'Linking…' : 'Link enquiry'}</Button>
          </div>
        </div>)}
      </div>}
      {unattributedSalesQuery.hasNextPage ? <Button type="button" variant="outline" size="sm" onClick={() => void unattributedSalesQuery.fetchNextPage()} disabled={unattributedSalesQuery.isFetchingNextPage}>{unattributedSalesQuery.isFetchingNextPage ? 'Loading…' : 'Load older unattributed sales'}</Button> : null}
      {merchantEnquiries.length === 0 && unattributedSales.length > 0 ? <p className="mt-2 text-xs text-muted-foreground">No seller-owned enquiries are available to link yet. Your recorded sales remain saved as unattributed.</p> : null}
    </CardContent></Card>

    {buyerQr ? <Card>
      <CardHeader><CardTitle>Buyer confirmation QR</CardTitle><p className="text-sm text-muted-foreground">Ask the buyer to scan this one-time code with their phone. It expires {new Date(buyerQr.expiresAt).toLocaleString()}.</p></CardHeader>
      <CardContent className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        <div className="rounded-md bg-white p-3"><QRCode value={buyerQr.url} size={192} /></div>
        <div className="min-w-0 space-y-2 text-sm">
          <p className="font-medium">The buyer confirms receipt or reports a problem.</p>
          <p className="text-xs text-muted-foreground">A signed-in buyer can link the response to their Mudaala identity. An unsigned response remains an unlinked attestation and is not treated as equally strong evidence.</p>
          <a href={buyerQr.url} className="break-all text-primary underline underline-offset-2">Open confirmation link</a>
          <div><Button type="button" variant="ghost" size="sm" onClick={() => setBuyerQr(null)}>Close QR</Button></div>
        </div>
      </CardContent>
    </Card> : null}

    <Card><CardHeader><CardTitle>Recent recorded sales</CardTitle></CardHeader><CardContent>
      {salesQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading sales…</p> : sales.length === 0 ? <p className="text-sm text-muted-foreground">No sales recorded yet. Include in-person and WhatsApp sales.</p> : <div className="divide-y">{sales.map((sale) => <div key={sale.id} className="flex flex-wrap items-start gap-3 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{sale.items.map((item) => (formatQuantity(item.quantity, item.unit) ?? item.quantity + ' ' + item.unit) + ' · ' + item.productName).join(', ')}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(sale.soldAt).toLocaleString()} · {sale.channel.replace('_', ' ').toLowerCase()}</p></div><div className="text-right"><p className="text-sm font-semibold tabular-nums">{sale.status === 'VOIDED' ? 'Voided · ' + ugx(sale.revenue) : ugx(sale.revenue)}</p><p className="text-xs text-muted-foreground">{sale.status === 'VOIDED' ? 'Excluded from active sales' : sale.grossProfit === null ? 'Profit unknown' : 'Est. gross profit ' + ugx(sale.grossProfit)}</p><p className="text-xs">{sale.status === 'VOIDED' ? 'Voided record' : sale.attribution === 'MUDAALA_ENQUIRY' ? 'Linked to Mudaala enquiry' : 'Unattributed sale'}</p><p className="mt-1 text-xs text-muted-foreground">{sale.buyerConfirmationStatus === 'CONFIRMED' ? (sale.buyerConfirmationIdentity === 'IDENTITY_LINKED' ? 'Buyer confirmed · identity linked' : 'Buyer confirmed · identity not linked') : sale.buyerConfirmationStatus === 'DISPUTED' ? 'Buyer reported a problem' : sale.buyerConfirmationStatus === 'AWAITING_BUYER' ? 'Awaiting buyer response' : sale.buyerConfirmationStatus === 'DELIVERY_FAILED' ? 'Confirmation message failed' : sale.buyerConfirmationStatus === 'EXPIRED' ? 'Confirmation link expired' : 'Buyer confirmation not requested'}</p></div><div className="flex flex-col items-end gap-2">{sale.status === 'COMPLETED' && !sale.buyerConfirmedAt ? <Button variant="outline" size="sm" onClick={() => requestBuyerConfirmation.mutate(sale.id)} disabled={requestBuyerConfirmation.isPending}>{requestBuyerConfirmation.isPending ? 'Preparing…' : sale.buyerConfirmationStatus === 'AWAITING_BUYER' ? (sale.buyerConfirmationRequestChannel === 'QR' ? 'Show QR again' : 'Send again') : sale.enquiryId ? 'Ask buyer to confirm' : 'Show buyer QR'}</Button> : null}{sale.status === 'COMPLETED' ? (voidSaleId === sale.id ? <form className="mt-2 flex flex-col gap-2" onSubmit={submitVoid}><Label htmlFor={'void-sale-reason-' + sale.id}>Why is this sale being voided?</Label><Input id={'void-sale-reason-' + sale.id} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} minLength={3} maxLength={300} required placeholder="e.g. entered twice or wrong quantity" /><div className="flex gap-2"><Button type="submit" variant="outline" size="sm" disabled={voidSale.isPending || voidReason.trim().length < 3}>{voidSale.isPending ? 'Voiding…' : 'Confirm void'}</Button><Button type="button" variant="ghost" size="sm" onClick={() => { setVoidSaleId(''); setVoidReason('') }}>Cancel</Button></div><p className="text-xs text-muted-foreground">The sale remains in history. Tracked stock is reversed; this does not reverse a payment.</p></form> : <Button variant="ghost" size="sm" onClick={() => { setVoidSaleId(sale.id); setVoidReason(''); setError('') }} disabled={voidSale.isPending}>Void</Button>) : null}</div></div>)}</div>}
      {salesQuery.hasNextPage ? <Button type="button" size="sm" variant="outline" onClick={() => void salesQuery.fetchNextPage()} disabled={salesQuery.isFetchingNextPage}>{salesQuery.isFetchingNextPage ? 'Loading…' : 'Load older sales'}</Button> : null}
      <p className="mt-3 text-xs text-muted-foreground">Gross profit uses entered product costs and excludes rent, transport, wages and other operating expenses. Use CSV export for a complete portable record.</p>
    </CardContent></Card>
  </section>
}
