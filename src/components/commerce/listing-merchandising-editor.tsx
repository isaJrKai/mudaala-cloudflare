'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { apiGet, apiPut } from '@/lib/client'
import { grammarForCategory } from '@/lib/showroom/merchandising-grammar'

type Attribute = {
  key: string
  label: string
  valueType: 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'MEASUREMENT'
  textValue: string | null
  numericValue: number | null
  booleanValue: boolean | null
  unit: string | null
  displayOrder: number
}
type Tier = { minQuantity: number; maxQuantity: number | null; unitPrice: number }
type ImageRole = 'MODEL' | 'PACKSHOT' | 'SCENE' | 'TECHNICAL' | 'DETAIL'
type Response = { attributes: Attribute[]; priceTiers: Tier[]; imageRoles?: Record<string, ImageRole> }

const emptyAttribute = (): Attribute => ({
  key: '', label: '', valueType: 'TEXT', textValue: '', numericValue: null,
  booleanValue: null, unit: null, displayOrder: 0,
})
const emptyTier = (): Tier => ({ minQuantity: 1, maxQuantity: null, unitPrice: 0 })

function serializeAttribute(attribute: Attribute, index: number) {
  const key = attribute.key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return {
    key,
    label: attribute.label.trim(),
    valueType: attribute.valueType,
    textValue: attribute.valueType === 'TEXT' ? (attribute.textValue?.trim() || null) : null,
    numericValue: attribute.valueType === 'NUMBER' || attribute.valueType === 'MEASUREMENT' ? attribute.numericValue : null,
    booleanValue: attribute.valueType === 'BOOLEAN' ? attribute.booleanValue : null,
    unit: attribute.valueType === 'MEASUREMENT' ? (attribute.unit?.trim() || null) : null,
    displayOrder: index,
  }
}

export function ListingMerchandisingEditor({ listingId, category, currency = 'UGX', photos = [] }: {
  listingId: string
  category: string
  currency?: string
  photos?: string[]
}) {
  const [attributes, setAttributes] = useState<Attribute[]>([])
  const [tiers, setTiers] = useState<Tier[]>([])
  const [imageRoles, setImageRoles] = useState<Record<string, ImageRole>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const grammar = grammarForCategory(category)

  useEffect(() => {
    let active = true
    apiGet<Response>(`/api/my/listings/${encodeURIComponent(listingId)}/merchandising-data`)
      .then((data) => {
        if (!active) return
        setAttributes(data.attributes)
        setTiers(data.priceTiers)
        setImageRoles(data.imageRoles || {})
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load product merchandising data.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [listingId])

  function updateAttribute(index: number, patch: Partial<Attribute>) {
    setAttributes((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item))
  }

  async function save() {
    setError('')
    setNotice('')
    const payload = {
      attributes: attributes.map(serializeAttribute),
      imageRoles: Object.fromEntries(Object.entries(imageRoles).filter(([url]) => photos.includes(url))),
      priceTiers: tiers.map((tier) => ({
        minQuantity: Number(tier.minQuantity),
        maxQuantity: tier.maxQuantity === null || Number.isNaN(Number(tier.maxQuantity)) ? null : Number(tier.maxQuantity),
        unitPrice: Number(tier.unitPrice),
      })),
    }
    setSaving(true)
    try {
      await apiPut(`/api/my/listings/${encodeURIComponent(listingId)}/merchandising-data`, payload)
      setNotice('Product specifications and quantity prices saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save product merchandising data.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="merchandising-data-heading">
      <header>
        <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-primary">Showroom merchandising</p>
        <h2 id="merchandising-data-heading" className="mt-1 text-base font-semibold">Product specifications and quantity prices</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Add structured facts that help buyers compare products. {grammar ? `The ${grammar} layout will use these facts in its own order.` : 'These facts remain available to the showroom when its category layout is confirmed.'}
        </p>
      </header>

      {loading ? <p className="text-sm text-muted-foreground">Loading product data…</p> : (
        <>
          <div className="space-y-3 border-t pt-4">
        <div><h3 className="text-sm font-semibold">Photo roles</h3><p className="text-xs text-muted-foreground">Tell each showroom layout what a photo shows. Unclassified photos are kept unchanged.</p></div>
        {photos.length ? photos.map((url, index) => (
          <div key={url} className="flex items-center gap-3 rounded-lg border border-border/70 p-2">
            <div className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted"><Image src={url} alt={`Product photo ${index + 1}`} fill unoptimized sizes="56px" className="object-cover" /></div>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">Photo {index + 1}</p><label className="mt-1 block"><span className="sr-only">Role for photo {index + 1}</span><select value={imageRoles[url] || ''} onChange={(event) => setImageRoles((current) => {
              const next = { ...current }
              if (event.target.value) next[url] = event.target.value as ImageRole
              else delete next[url]
              return next
            })} className="h-9 w-full rounded-md border bg-background px-2 text-xs"><option value="">Unclassified</option><option value="MODEL">Model / person</option><option value="PACKSHOT">Packshot</option><option value="SCENE">Room / in-situ scene</option><option value="TECHNICAL">Technical / scale reference</option><option value="DETAIL">Close-up detail</option></select></label></div>
          </div>
        )) : <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">Add product photos above before assigning photo roles.</p>}
      </div>

      <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div><h3 className="text-sm font-semibold">Typed attributes</h3><p className="text-xs text-muted-foreground">Examples: fabric, pack size, material, gauge, width or seats</p></div>
              <button type="button" onClick={() => setAttributes((current) => [...current, { ...emptyAttribute(), displayOrder: current.length }])} className="min-h-10 rounded-full border px-3 text-xs font-semibold">Add attribute</button>
            </div>
            {attributes.map((attribute, index) => (
              <div key={index} className="grid gap-2 rounded-lg border border-border/70 p-3 sm:grid-cols-12">
                <label className="space-y-1 sm:col-span-3"><span className="text-[11px] text-muted-foreground">Attribute name</span><input value={attribute.label} onChange={(event) => updateAttribute(index, { label: event.target.value, key: event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') })} maxLength={80} placeholder="e.g. Material" className="h-10 w-full rounded-md border bg-background px-2 text-sm" /></label>
                <label className="space-y-1 sm:col-span-2"><span className="text-[11px] text-muted-foreground">Value type</span><select value={attribute.valueType} onChange={(event) => updateAttribute(index, { valueType: event.target.value as Attribute['valueType'], textValue: '', numericValue: null, booleanValue: null, unit: null })} className="h-10 w-full rounded-md border bg-background px-2 text-sm"><option value="TEXT">Text</option><option value="NUMBER">Number</option><option value="MEASUREMENT">Measurement</option><option value="BOOLEAN">Yes / no</option></select></label>
                <label className="space-y-1 sm:col-span-4"><span className="text-[11px] text-muted-foreground">Value</span>{attribute.valueType === 'BOOLEAN' ? <select value={attribute.booleanValue === null ? '' : String(attribute.booleanValue)} onChange={(event) => updateAttribute(index, { booleanValue: event.target.value === '' ? null : event.target.value === 'true' })} className="h-10 w-full rounded-md border bg-background px-2 text-sm"><option value="">Choose…</option><option value="true">Yes</option><option value="false">No</option></select> : attribute.valueType === 'TEXT' ? <input value={attribute.textValue ?? ''} onChange={(event) => updateAttribute(index, { textValue: event.target.value })} maxLength={240} className="h-10 w-full rounded-md border bg-background px-2 text-sm" /> : <input type="number" step="any" value={attribute.numericValue ?? ''} onChange={(event) => updateAttribute(index, { numericValue: event.target.value === '' ? null : Number(event.target.value) })} className="h-10 w-full rounded-md border bg-background px-2 text-sm" />}</label>
                {attribute.valueType === 'MEASUREMENT' ? <label className="space-y-1 sm:col-span-2"><span className="text-[11px] text-muted-foreground">Unit</span><input value={attribute.unit ?? ''} onChange={(event) => updateAttribute(index, { unit: event.target.value })} maxLength={24} placeholder="mm, kg, m" className="h-10 w-full rounded-md border bg-background px-2 text-sm" /></label> : null}
                <div className="flex items-end sm:col-span-1"><button type="button" onClick={() => setAttributes((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${attribute.label || 'attribute'}`} className="min-h-10 w-full rounded-md border px-2 text-xs text-muted-foreground hover:text-destructive">Remove</button></div>
              </div>
            ))}
            {!attributes.length ? <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">No typed attributes yet. Add only facts you can verify.</p> : null}
          </div>

          <div className="space-y-3 border-t pt-4">
            <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Wholesale quantity prices</h3><p className="text-xs text-muted-foreground">Optional. Each range must be non-overlapping.</p></div><button type="button" onClick={() => setTiers((current) => [...current, { ...emptyTier(), minQuantity: current.length ? Math.max(...current.map((tier) => tier.maxQuantity ?? tier.minQuantity)) + 1 : 1 }])} className="min-h-10 rounded-full border px-3 text-xs font-semibold">Add price band</button></div>
            {tiers.map((tier, index) => (
              <div key={index} className="grid grid-cols-1 items-end gap-2 rounded-lg border border-border/70 p-3 sm:grid-cols-[1fr_1fr_1.2fr_auto]">
                <label className="space-y-1"><span className="text-[11px] text-muted-foreground">From quantity</span><input type="number" min="0.001" step="0.001" value={tier.minQuantity} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, minQuantity: Number(event.target.value) } : item))} className="h-10 w-full rounded-md border bg-background px-2 text-sm" /></label>
                <label className="space-y-1"><span className="text-[11px] text-muted-foreground">To quantity (blank = no limit)</span><input type="number" min="0.001" step="0.001" value={tier.maxQuantity ?? ''} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, maxQuantity: event.target.value === '' ? null : Number(event.target.value) } : item))} className="h-10 w-full rounded-md border bg-background px-2 text-sm" /></label>
                <label className="space-y-1"><span className="text-[11px] text-muted-foreground">Unit price ({currency})</span><input type="number" min="0" step="1" value={tier.unitPrice} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, unitPrice: Number(event.target.value) } : item))} className="h-10 w-full rounded-md border bg-background px-2 text-sm" /></label>
                <button type="button" onClick={() => setTiers((current) => current.filter((_, i) => i !== index))} className="min-h-10 rounded-md border px-3 text-xs text-muted-foreground hover:text-destructive">Remove</button>
              </div>
            ))}
            {!tiers.length ? <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">No quantity pricing. Your standard product price remains in use.</p> : null}
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-primary">{notice}</p> : null}
          <div className="flex justify-end"><button type="button" onClick={() => void save()} disabled={saving} className="min-h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? 'Saving…' : 'Save product data'}</button></div>
        </>
      )}
    </section>
  )
}
