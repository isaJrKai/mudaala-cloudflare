'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPost } from '@/lib/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type InventoryProduct = {
  id: string
  name: string
  unit: string
  currency: string
  trackInventory: boolean
  archived: boolean
  stockOnHand: number
  reorderLevel: number
}

type SupplierProduct = {
  listingId: string
  title: string
  unit: string | null
  wholesalePrice: number
  minimumQuantity: number
  packIncrement: number
}

type SupplierPartnership = {
  id: string
  status: string
  acceptedTermsAt: string | null
  conditionText: string | null
  offeredProducts: SupplierProduct[]
}

type RetailerApplication = {
  id: string
  supplier: { name: string }
  partnership: SupplierPartnership | null
}

type Recommendation = {
  businessProductId: string
  businessProductName: string
  inventoryUnit: string
  stockOnHand: string
  reorderLevel: string
  partnershipId: string
  supplierBusinessName: string
  supplierProductName: string
  supplierUnit: string | null
  acceptedUnitPrice: string
  minimumQuantity: string
  packIncrement: string
  openingOrderMinimum: string | null
  reorderOrderMinimum: string | null
  paymentMethod: string
  conditionText: string | null
  status: string
  suggestedQuantity: string | null
  estimatedTotal: string | null
}

type ReviewResult = {
  orderScopeNote?: string
  recommendations?: Recommendation[]
}

type ReviewTask = {
  id: string
  status: string
  createdAt: string
  failureCode: string | null
  result: ReviewResult | null
}

type TaskDetail = { task: ReviewTask; events: { id: string; eventType: string; createdAt: string }[] }

const statusLabels: Record<string, string> = {
  RESTOCK_RECOMMENDED: 'Restock suggested',
  STOCK_ADEQUATE: 'Stock looks adequate',
  INVENTORY_NOT_TRACKED: 'Stock tracking is off',
  TERMS_REQUIREMENTS_INCOMPLETE: 'Complete the agreed first-order requirements',
  PARTNERSHIP_CONDITION_UNVERIFIED: 'Supplier condition needs manual confirmation',
  SUPPLIER_OFFER_UNAVAILABLE: 'Supplier offer is no longer available',
  SUPPLIER_AVAILABILITY_UNCONFIRMED: 'Supplier availability is not confirmed',
  SUPPLIER_OUT_OF_STOCK: 'Supplier reports no stock',
  CURRENCY_MISMATCH: 'Currency does not match',
  UNIT_MISMATCH: 'Stock units do not match',
}

function formatMoney(value: string | null): string | null {
  if (value === null) return null
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  return new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX', maximumFractionDigits: 0 }).format(amount)
}

export function SupplierRestockReviewPanel({ products }: { products: InventoryProduct[] }) {
  const queryClient = useQueryClient()
  const [productId, setProductId] = useState('')
  const [partnershipId, setPartnershipId] = useState('')
  const [supplierProductId, setSupplierProductId] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [error, setError] = useState('')

  const trackedProducts = useMemo(
    () => products.filter((product) => !product.archived && product.trackInventory),
    [products],
  )

  const partnershipsQuery = useQuery({
    queryKey: ['supplier-restock-partnerships'],
    queryFn: () => apiGet<{ applications: RetailerApplication[] }>('/api/my/retailer-applications'),
    staleTime: 30_000,
  })
  const partnerships = useMemo(() => (partnershipsQuery.data?.applications ?? [])
    .filter((application) => {
      const connection = application.partnership
      return Boolean(
        connection
        && connection.acceptedTermsAt
        && ['ACTIVE', 'CONDITIONAL'].includes(connection.status)
        && connection.offeredProducts.length > 0,
      )
    }), [partnershipsQuery.data?.applications])
  const selectedPartnership = partnerships.find((application) => application.partnership?.id === partnershipId)
  const supplierProducts = selectedPartnership?.partnership?.offeredProducts ?? []

  const taskListQuery = useQuery({
    queryKey: ['supplier-restock-review-tasks'],
    queryFn: () => apiGet<{ tasks: ReviewTask[] }>('/api/my/supplier-restock-reviews'),
    staleTime: 10_000,
  })
  const detailQuery = useQuery({
    queryKey: ['supplier-restock-review-task', selectedTaskId],
    queryFn: () => apiGet<TaskDetail>('/api/my/supplier-restock-reviews/' + encodeURIComponent(selectedTaskId)),
    enabled: Boolean(selectedTaskId),
    staleTime: 0,
    refetchInterval: (query) => {
      const status = query.state.data?.task.status
      return status === 'queued' || status === 'running' || status === 'cancel_requested' ? 5_000 : false
    },
  })

  const submitReview = useMutation({
    mutationFn: (input: { idempotencyKey: string; matches: { businessProductId: string; partnershipId: string; supplierProductId: string }[] }) =>
      apiPost<{ task: ReviewTask; replayed: boolean }>('/api/my/supplier-restock-reviews', input),
    onSuccess: async (response) => {
      setSelectedTaskId(response.task.id)
      setIdempotencyKey('')
      setError('')
      await queryClient.invalidateQueries({ queryKey: ['supplier-restock-review-tasks'] })
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : 'Could not request the restock review.'),
  })

  const cancelReview = useMutation({
    mutationFn: () => apiDelete<{ task: ReviewTask }>('/api/my/supplier-restock-reviews/' + encodeURIComponent(selectedTaskId)),
    onSuccess: async (response) => {
      setError('')
      await queryClient.invalidateQueries({ queryKey: ['supplier-restock-review-task', selectedTaskId] })
      await queryClient.invalidateQueries({ queryKey: ['supplier-restock-review-tasks'] })
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : 'Could not cancel this review.'),
  })

  const canSubmit = trackedProducts.some((product) => product.id === productId)
    && Boolean(selectedPartnership)
    && supplierProducts.some((product) => product.listingId === supplierProductId)
    && !submitReview.isPending

  function requestReview() {
    if (!canSubmit) return
    const key = idempotencyKey || crypto.randomUUID()
    setIdempotencyKey(key)
    setError('')
    submitReview.mutate({
      idempotencyKey: key,
      matches: [{ businessProductId: productId, partnershipId, supplierProductId }],
    })
  }

  const currentTask = detailQuery.data?.task
  const activeTask = currentTask && ['queued', 'running', 'cancel_requested'].includes(currentTask.status)

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Supplier restock review</CardTitle>
        <p className="text-sm text-muted-foreground">
          Compare one stock item with an accepted supplier offer. This produces a recommendation only.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {partnershipsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Checking accepted supplier connections…</p>
        ) : partnerships.length === 0 ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
            No accepted supplier offers are available yet. Accepted supplier products will appear here.
          </p>
        ) : trackedProducts.length === 0 ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
            Add a stock item with inventory tracking before requesting a restock review.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Your stock item</span>
              <select
                value={productId}
                onChange={(event) => { setProductId(event.target.value); setIdempotencyKey('') }}
                className="flex h-10 w-full rounded-md border bg-background px-3"
              >
                <option value="">Choose item…</option>
                {trackedProducts.map((product) => (
                  <option key={product.id} value={product.id}>{product.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Accepted supplier</span>
              <select
                value={partnershipId}
                onChange={(event) => { setPartnershipId(event.target.value); setSupplierProductId(''); setIdempotencyKey('') }}
                className="flex h-10 w-full rounded-md border bg-background px-3"
              >
                <option value="">Choose supplier…</option>
                {partnerships.map((application) => (
                  <option key={application.partnership!.id} value={application.partnership!.id}>
                    {application.supplier.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Supplier product</span>
              <select
                value={supplierProductId}
                onChange={(event) => { setSupplierProductId(event.target.value); setIdempotencyKey('') }}
                disabled={!selectedPartnership}
                className="flex h-10 w-full rounded-md border bg-background px-3"
              >
                <option value="">Choose offer…</option>
                {supplierProducts.map((product) => (
                  <option key={product.listingId} value={product.listingId}>
                    {product.title}{product.unit ? ' · ' + product.unit : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {selectedPartnership?.partnership?.status === 'CONDITIONAL' ? (
          <p className="text-xs text-muted-foreground">This supplier connection is conditional. The review will hold any restock suggestion until its condition is manually confirmed.</p>
        ) : null}

        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {partnershipsQuery.isError ? (
          <p className="text-sm text-muted-foreground">Accepted supplier connections could not be loaded. <Button type="button" variant="link" size="sm" onClick={() => void partnershipsQuery.refetch()}>Retry</Button></p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={requestReview} disabled={!canSubmit}>
            {submitReview.isPending ? 'Requesting review…' : 'Review restock'}
          </Button>
          <span className="text-xs text-muted-foreground">No order is placed and your stock record is not changed.</span>
        </div>

        {taskListQuery.data?.tasks.length ? (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-medium">Recent reviews</p>
            <div className="flex flex-wrap gap-2">
              {taskListQuery.data.tasks.map((task) => (
                <Button key={task.id} type="button" size="sm" variant={task.id === selectedTaskId ? 'secondary' : 'outline'} onClick={() => setSelectedTaskId(task.id)}>
                  {new Date(task.createdAt).toLocaleDateString()} · {task.status.replace('_', ' ').toLowerCase()}
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        {currentTask ? (
          <div className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">Review status: {currentTask.status.replace('_', ' ').toLowerCase()}</p>
                <p className="text-xs text-muted-foreground">Requested {new Date(currentTask.createdAt).toLocaleString()}</p>
              </div>
              {activeTask ? (
                <Button type="button" size="sm" variant="outline" disabled={cancelReview.isPending} onClick={() => cancelReview.mutate()}>
                  {cancelReview.isPending ? 'Cancelling…' : 'Cancel review'}
                </Button>
              ) : null}
            </div>
            {currentTask.failureCode ? <p className="text-sm text-muted-foreground">The review could not finish: {currentTask.failureCode.replaceAll('_', ' ')}.</p> : null}
            {currentTask.result?.recommendations?.map((item) => (
              <div key={item.businessProductId + ':' + item.partnershipId + ':' + item.supplierProductName} className="space-y-2 border-t pt-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{item.businessProductName}</p>
                    <p className="text-xs text-muted-foreground">{item.supplierBusinessName} · {item.supplierProductName}</p>
                  </div>
                  <p className="text-sm font-medium">{statusLabels[item.status] ?? item.status.replaceAll('_', ' ').toLowerCase()}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Current stock: {item.stockOnHand} {item.inventoryUnit} · Alert at {item.reorderLevel} {item.inventoryUnit}
                </p>
                {item.suggestedQuantity !== null ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 p-2 text-sm">
                    <span>Suggested quantity: <strong>{item.suggestedQuantity} {item.supplierUnit}</strong></span>
                    {formatMoney(item.estimatedTotal) ? <strong>{formatMoney(item.estimatedTotal)}</strong> : null}
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Accepted price: UGX {item.acceptedUnitPrice} per {item.supplierUnit ?? 'unit'} · Minimum {item.minimumQuantity} · Pack {item.packIncrement}
                </p>
                {item.conditionText ? <p className="text-xs text-muted-foreground">Supplier condition: {item.conditionText}</p> : null}
              </div>
            ))}
            {currentTask.result?.orderScopeNote ? <p className="border-t pt-2 text-xs text-muted-foreground">{currentTask.result.orderScopeNote}</p> : null}
            {detailQuery.isError ? <p className="text-xs text-destructive">Could not refresh this review. <Button type="button" size="sm" variant="link" onClick={() => void detailQuery.refetch()}>Retry</Button></p> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
