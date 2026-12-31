'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { apiPatch } from '@/lib/client'
import { useToast } from '@/hooks/use-toast'

type Availability = 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'

type Props = {
  listingId: string
  availabilityStatus: Availability
  availabilityUpdatedAt: string | null
  collectionAvailable: boolean
  sellerDeliveryAvailable: boolean
  deliveryNotes: string | null
  hasTrackedInventory: boolean
}

export function ListingFulfilmentSettings({
  listingId,
  availabilityStatus: initialAvailability,
  availabilityUpdatedAt,
  collectionAvailable: initialCollection,
  sellerDeliveryAvailable: initialDelivery,
  deliveryNotes: initialNotes,
  hasTrackedInventory,
}: Props) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [availability, setAvailability] = useState<Availability>(initialAvailability)
  const [collection, setCollection] = useState(initialCollection)
  const [delivery, setDelivery] = useState(initialDelivery)
  const [notes, setNotes] = useState(initialNotes ?? '')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function confirmAvailability() {
    if (hasTrackedInventory || availability === 'UNKNOWN') return
    setConfirming(true)
    try {
      // Re-sending the selected status uses the existing owner-only API path
      // to refresh availabilityUpdatedAt without changing stock quantities.
      await apiPatch('/api/listings/' + encodeURIComponent(listingId), {
        availabilityStatus: availability,
      })
      await queryClient.invalidateQueries({ queryKey: ['listing', listingId] })
      await queryClient.invalidateQueries({ queryKey: ['my-listings'] })
      toast({ title: 'Availability confirmed' })
    } catch (error) {
      toast({
        title: 'Could not confirm availability',
        description: error instanceof Error ? error.message : 'Try again.',
        variant: 'destructive',
      })
    } finally {
      setConfirming(false)
    }
  }

  async function save() {
    setSaving(true)
    try {
      await apiPatch('/api/listings/' + encodeURIComponent(listingId), {
        ...(!hasTrackedInventory ? { availabilityStatus: availability } : {}),
        collectionAvailable: collection,
        sellerDeliveryAvailable: delivery,
        deliveryNotes: notes.trim() || null,
      })
      await queryClient.invalidateQueries({ queryKey: ['listing', listingId] })
      await queryClient.invalidateQueries({ queryKey: ['my-listings'] })
      toast({ title: 'Product information updated' })
    } catch (error) {
      toast({
        title: 'Could not update product information',
        description: error instanceof Error ? error.message : 'Try again.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-4 rounded-xl border-2 border-primary/20 bg-primary/[0.035] p-4" aria-label="Seller fulfilment and stock settings">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Your stock & fulfilment</h2>
          <p className="mt-1 text-xs text-muted-foreground">Tell buyers what is available before they contact you.</p>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">Seller controls</span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-2.5 rounded-lg border bg-card p-3">
          <Checkbox checked={collection} onCheckedChange={(value) => setCollection(value === true)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Collection from shop</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">Customers can collect in person.</span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 rounded-lg border bg-card p-3">
          <Checkbox checked={delivery} onCheckedChange={(value) => setDelivery(value === true)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Seller delivery</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">Your shop can arrange delivery.</span>
          </span>
        </label>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-1.5">
          {hasTrackedInventory ? (
            <div className="rounded-lg border bg-card p-3">
              <p className="text-sm font-medium">Stock linked to inventory</p>
              <p className="mt-1 text-xs text-muted-foreground">Availability follows your recorded stock. Update quantities in My Business.</p>
            </div>
          ) : (
            <>
              <Label htmlFor={listingId + '-availability'}>Availability</Label>
              <Select value={availability} onValueChange={(value) => setAvailability(value as Availability)}>
                <SelectTrigger id={listingId + '-availability'}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNKNOWN">Not confirmed</SelectItem>
                  <SelectItem value="IN_STOCK">In stock</SelectItem>
                  <SelectItem value="AVAILABLE_ON_ORDER">Available on order</SelectItem>
                  <SelectItem value="OUT_OF_STOCK">Out of stock</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  {availability !== 'UNKNOWN' && availabilityUpdatedAt && Number.isFinite(new Date(availabilityUpdatedAt).getTime())
                    ? 'Last confirmed ' + new Date(availabilityUpdatedAt).toLocaleDateString('en-UG', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'Not confirmed yet'}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void confirmAvailability()}
                  disabled={confirming || saving || availability === 'UNKNOWN'}
                >
                  {confirming ? 'Confirming…' : 'Confirm availability'}
                </Button>
              </div>
            </>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={listingId + '-delivery-notes'}>Delivery / collection notes</Label>
          <Textarea
            id={listingId + '-delivery-notes'}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="e.g. Delivery within Kampala; fee agreed before dispatch."
          />
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11px] text-muted-foreground">Only the options you tick are shown as available. Agree fees and timing with the buyer.</p>
        <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save product info'}
        </Button>
      </div>
    </section>
  )
}
