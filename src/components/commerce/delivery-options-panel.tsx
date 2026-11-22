'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/client'
import { useToast } from '@/hooks/use-toast'

type DeliveryOption = {
  id: string
  name: string
  method: 'PICKUP' | 'SELLER_DELIVERY' | 'COURIER'
  district: string | null
  area: string | null
  fee: number
  minDays: number
  maxDays: number
  isFastDelivery: boolean
  isActive: boolean
}

const empty: { name: string; method: DeliveryOption['method']; district: string; area: string; fee: string; minDays: string; maxDays: string; isFastDelivery: boolean } = { name: '', method: 'SELLER_DELIVERY', district: '', area: '', fee: '0', minDays: '', maxDays: '', isFastDelivery: false }

export function DeliveryOptionsPanel() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: () => apiGet<{ profile: { id: string } | null }>('/api/profile'),
  })
  const query = useQuery({
    queryKey: ['delivery-options'],
    queryFn: () => apiGet<{ options: DeliveryOption[] }>('/api/my/delivery-options'),
    enabled: Boolean(profileQuery.data?.profile),
  })
  const options = query.data?.options ?? []
  const deliveryOptions = options.filter((option) => option.method !== 'PICKUP')
  const deliveryAvailable = deliveryOptions.some((option) => option.isActive)
  const fastDelivery = deliveryOptions.some((option) => option.isActive && option.isFastDelivery)

  async function createOption() {
    setSaving(true)
    try {
      if (form.isFastDelivery && !form.area.trim() && !form.district.trim()) {
        toast({ title: 'Add a delivery area first', description: 'Fast delivery is only shown when buyers can see the area and delivery window.', variant: 'destructive' })
        return
      }
      await apiPost('/api/my/delivery-options', {
        name: form.name,
        method: form.method,
        district: form.district || null,
        area: form.area || null,
        fee: Number(form.fee),
        minDays: Number(form.minDays),
        maxDays: Number(form.maxDays),
        isFastDelivery: form.isFastDelivery,
      })
      setForm(empty)
      await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
      toast({ title: 'Delivery option saved' })
    } catch (error) {
      toast({ title: 'Could not save delivery option', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  async function toggle(option: DeliveryOption) {
    try {
      await apiPatch(`/api/my/delivery-options/${option.id}`, { isActive: !option.isActive, ...(!option.isActive ? {} : { isFastDelivery: false }) })
      await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
    } catch (error) {
      toast({ title: 'Could not update delivery option', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
    }
  }

  async function remove(option: DeliveryOption) {
    try {
      await apiDelete(`/api/my/delivery-options/${option.id}`)
      await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
      toast({ title: 'Delivery option deactivated' })
    } catch (error) {
      toast({ title: 'Could not deactivate option', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
    }
  }

  async function setDeliveryAvailable(enabled: boolean) {
    if (deliveryOptions.length === 0) {
      toast({ title: 'Add a delivery option first', description: 'Set an area, fee and delivery window, then make delivery available.' })
      return
    }
    try {
      await Promise.all(deliveryOptions.filter((option) => option.isActive !== enabled).map((option) =>
        apiPatch(`/api/my/delivery-options/${option.id}`, { isActive: enabled, ...(enabled ? {} : { isFastDelivery: false }) }),
      ))
      if (!enabled) setForm((current) => ({ ...current, isFastDelivery: false }))
      await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
    } catch (error) {
      toast({ title: 'Could not update delivery availability', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
    }
  }

  async function setFastDelivery(enabled: boolean) {
    if (!deliveryAvailable) return
    const active = deliveryOptions.filter((option) => option.isActive)
    if (!enabled) {
      try {
        await Promise.all(active.filter((option) => option.isFastDelivery).map((option) =>
          apiPatch(`/api/my/delivery-options/${option.id}`, { isFastDelivery: false }),
        ))
        await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
      } catch (error) {
        toast({ title: 'Could not update fast delivery', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
      }
      return
    }
    const configured = active.find((option) =>
      Boolean(option.area?.trim() || option.district?.trim()) &&
      Number.isInteger(option.minDays) && Number.isInteger(option.maxDays) && option.maxDays >= option.minDays,
    )
    if (!configured) {
      setForm((current) => ({ ...current, isFastDelivery: true }))
      toast({ title: 'Add an area and delivery window first', description: 'Fast delivery is only advertised when its service area and estimated time are configured.' })
      return
    }
    try {
      await Promise.all(active.filter((option) => option.isFastDelivery !== (option.id === configured.id)).map((option) =>
        apiPatch(`/api/my/delivery-options/${option.id}`, { isFastDelivery: option.id === configured.id }),
      ))
      await queryClient.invalidateQueries({ queryKey: ['delivery-options'] })
      await queryClient.invalidateQueries({ queryKey: ['shop-delivery-options'] })
    } catch (error) {
      toast({ title: 'Could not update fast delivery', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' })
    }
  }

  if (!profileQuery.data?.profile) return null

  return (
    <section className="rounded-xl border border-border/80 bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2"><Truck className="size-4 text-primary" /><h2 className="text-sm font-semibold">Delivery and collection</h2></div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Set the areas you serve, fees and estimated delivery windows. Buyers see these as estimates until you confirm an order.</p>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 rounded-lg bg-secondary/35 px-3 py-2.5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={deliveryAvailable} onChange={(event) => void setDeliveryAvailable(event.target.checked)} />
          Delivery available
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={fastDelivery} disabled={!deliveryAvailable} onChange={(event) => void setFastDelivery(event.target.checked)} />
          Fast delivery
        </label>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Input value={form.name} placeholder="Option name · e.g. Kampala delivery" onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))} />
        <Select value={form.method} onValueChange={(value: DeliveryOption['method']) => setForm((v) => ({ ...v, method: value, isFastDelivery: value === 'PICKUP' ? false : v.isFastDelivery }))}>
          <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
            <SelectItem value="PICKUP">Customer pickup</SelectItem>
            <SelectItem value="SELLER_DELIVERY">Seller delivery</SelectItem>
            <SelectItem value="COURIER">Courier</SelectItem>
          </SelectContent>
        </Select>
        <Input value={form.district} placeholder="District · optional" onChange={(e) => setForm((v) => ({ ...v, district: e.target.value }))} />
        <Input value={form.area} placeholder="Area or neighbourhood · optional" onChange={(e) => setForm((v) => ({ ...v, area: e.target.value }))} />
        <Input type="number" min="0" step="1" value={form.fee} placeholder="Delivery fee (UGX)" onChange={(e) => setForm((v) => ({ ...v, fee: e.target.value }))} />
        <div className="grid grid-cols-2 gap-2"><Input aria-label="Minimum days" type="number" min="0" max="60" value={form.minDays} onChange={(e) => setForm((v) => ({ ...v, minDays: e.target.value }))} /><Input aria-label="Maximum days" type="number" min="0" max="60" value={form.maxDays} onChange={(e) => setForm((v) => ({ ...v, maxDays: e.target.value }))} /></div>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={form.isFastDelivery} disabled={form.method === 'PICKUP' || !deliveryAvailable} onChange={(event) => setForm((current) => ({ ...current, isFastDelivery: event.target.checked }))} />
        <span><span className="font-medium">Fast delivery</span><span className="block text-xs text-muted-foreground">Requires a district or area and a clear delivery estimate. Buyers see this claim only while this option is active.</span></span>
      </label>
      <Button className="mt-3" size="sm" disabled={saving || !form.name.trim() || !form.minDays || !form.maxDays || Number(form.maxDays) < Number(form.minDays) || (form.isFastDelivery && !form.area.trim() && !form.district.trim())} onClick={() => void createOption()}><Plus className="mr-1 size-3.5" /> Add delivery option</Button>
      <div className="mt-4 space-y-2">
        {query.isLoading ? <p className="text-xs text-muted-foreground">Loading delivery options…</p> : null}
        {query.error ? <p className="text-xs text-destructive">Could not load delivery options.</p> : null}
        {options.map((option) => (
          <div key={option.id} className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5">
            <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">{option.name}{option.isFastDelivery && option.isActive ? <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">Fast delivery</span> : null}</p><p className="text-xs text-muted-foreground">{option.method.replace(/_/g, ' ').toLowerCase()} · {option.district ?? 'Any district'}{option.area ? ' · ' + option.area : ''} · UGX {option.fee.toLocaleString()} · {option.minDays}-{option.maxDays} days</p></div>
            <span className="text-xs text-muted-foreground">{option.isActive ? 'Active' : 'Inactive'}</span>
            <Button size="sm" variant="outline" onClick={() => void toggle(option)}>{option.isActive ? 'Pause' : 'Activate'}</Button>
            {option.isActive ? <Button size="sm" variant="ghost" onClick={() => void remove(option)} className="text-muted-foreground">Remove</Button> : null}
          </div>
        ))}
        {!query.isLoading && !query.error && (query.data?.options.length ?? 0) === 0 ? <p className="rounded-lg bg-secondary/35 px-3 py-3 text-xs text-muted-foreground">No delivery options yet. Add pickup or delivery terms for buyers to choose at checkout.</p> : null}
      </div>
    </section>
  )
}
