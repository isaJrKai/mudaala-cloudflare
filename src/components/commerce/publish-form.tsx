'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { apiPost, apiPatch, apiGet } from '@/lib/client'
import type { Listing } from '@/lib/client'
import { listingCreateSchema, listingVariantsSchema, fieldErrors } from '@/lib/validation'
import { listingFormCategoryFields } from '@/lib/listing-form-fields'
import { CATEGORIES, UNIT_KEYS, countryDef, unitLabel, unitOptionsForCategory } from '@/lib/constants'
import { findTaxonomyNode, taxonomyAncestors, taxonomyChildren } from '@/lib/product-taxonomy'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { ErrorState } from './listings-browse'
import { ListingListSkeleton } from './skeletons'
import { PhotoPicker } from './photo-picker'
import { cn } from '@/lib/utils'
import { copy } from '@/lib/copy'
import { quantityStepForUnit } from '@/lib/quantity-policy'

type VariantEditorRow = {
  key: string
  label: string
  options: Record<string, string>
  sku: string
  price: string
  stockQuantity: string
  trackInventory: boolean
  availabilityStatus: 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'
  photos: string[]
}

type TaxonomyFormDraft = {
  brand: string
  model: string
  attributes: Record<string, string | number | boolean>
}

interface FormState {
  type: 'OFFER' | 'REQUEST'
  title: string
  description: string
  category: string
  taxonomyId: string
  brand: string
  model: string
  attributes: Record<string, string | number | boolean>
  price: string
  compareAtPrice: string
  currency: string
  priceNegotiable: boolean
  unit: string
  quantity: string
  county: string
  area: string
  contactPhone: string
  contactWhatsapp: string
  photos: string[]
}

const CUSTOM_UNIT_VALUE = '__custom__'

const EMPTY_FORM: FormState = {
  type: 'OFFER',
  title: '',
  description: '',
  category: 'none',
  taxonomyId: 'none',
  brand: '',
  model: '',
  attributes: {},
  price: '',
  compareAtPrice: '',
  currency: 'UGX',
  priceNegotiable: false,
  unit: 'none',
  quantity: '',
  county: 'none',
  area: '',
  contactPhone: '',
  contactWhatsapp: '',
  photos: [],
}

function scrollToPublishSection(event: React.MouseEvent<HTMLAnchorElement>, sectionId: string) {
  event.preventDefault()
  const section = document.getElementById(sectionId)
  if (!section) return
  const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  section.scrollIntoView({ behavior, block: 'start' })
}

// Publish (and edit) a listing. Required fields are validated with the SAME
// shared schema the API uses; failed submissions preserve everything typed.
export function PublishForm() {
  const { navigate, setAuthOpen, view } = useAppStore()
  const requestPrefill = view.name === 'publish' && view.id?.startsWith('request:')
    ? view.id.slice('request:'.length).trim().slice(0, 120)
    : ''
  const { user, isLoading: sessionLoading } = useSession()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const profileQuery = useQuery({
    queryKey: ['profile', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ profile: { phone: string | null; whatsapp: string | null } | null }>('/api/profile'),
    staleTime: 60_000,
    retry: false,
  })

  const [form, setForm] = useState<FormState>(() => requestPrefill
    ? { ...EMPTY_FORM, type: 'REQUEST', title: requestPrefill }
    : EMPTY_FORM)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [customUnit, setCustomUnit] = useState('')
  const [taxonomyDrafts, setTaxonomyDrafts] = useState<Record<string, TaxonomyFormDraft>>({})
  const [showCompareAtPrice, setShowCompareAtPrice] = useState(false)
  const contactDefaultsApplied = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const unitOptions = useMemo(() => unitOptionsForCategory(form.category, form.taxonomyId), [form.category, form.taxonomyId])
  const selectedUnitLabel = form.unit === CUSTOM_UNIT_VALUE ? customUnit.trim() : form.unit !== 'none' ? unitLabel(form.unit) : ''
  const selectedUnitForQuantity = form.unit === CUSTOM_UNIT_VALUE ? customUnit.trim() || null : form.unit !== 'none' ? form.unit : null
  const quantityStep = quantityStepForUnit(selectedUnitForQuantity)
  const selectedTaxonomyPath = form.taxonomyId !== 'none' ? taxonomyAncestors(form.taxonomyId) : []
  const selectedTaxonomyGroup = selectedTaxonomyPath[1]?.id ?? 'none'
  const selectedTaxonomyType = selectedTaxonomyPath[2]?.id ?? 'none'
  const taxonomyGroupOptions = form.category !== 'none' ? taxonomyChildren(form.category) : []
  const taxonomyTypeOptions = selectedTaxonomyGroup !== 'none' ? taxonomyChildren(selectedTaxonomyGroup) : []
  const selectedTaxonomyAttributes = form.taxonomyId !== 'none' ? [...(findTaxonomyNode(form.taxonomyId)?.attributes ?? [])] : []

  useEffect(() => {
    if (!user || profileQuery.isLoading || contactDefaultsApplied.current === user.id) return
    contactDefaultsApplied.current = user.id
    // Apply saved shop defaults once. A later refetch must not overwrite a
    // seller who intentionally edited or cleared a contact field.
    setForm((current) => ({
      ...current,
      contactPhone: current.contactPhone === '' || current.contactPhone === user.phone
        ? profileQuery.data?.profile?.phone || user.phone
        : current.contactPhone,
      contactWhatsapp: current.contactWhatsapp === '' ? profileQuery.data?.profile?.whatsapp ?? '' : current.contactWhatsapp,
      currency: current.currency === 'UGX' ? countryDef(user.country ?? 'UG').currency : current.currency,
    }))
  }, [user, profileQuery.isLoading, profileQuery.data?.profile?.phone, profileQuery.data?.profile?.whatsapp])

  if (sessionLoading) {
    return <ListingListSkeleton count={3} />
  }

  if (!user) {
    return (
      <div className="rounded-lg border bg-card p-6 text-center">
        <h1 className="text-lg font-semibold">{copy.publish.signInTitle}</h1>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{copy.publish.signInSub}</p>
        <div className="mt-4 flex w-full flex-col justify-center gap-2 min-[400px]:flex-row">
          <Button className="w-full min-[400px]:w-auto" onClick={() => setAuthOpen(true)}>{copy.publish.signInCta}</Button>
          <Button className="w-full min-[400px]:w-auto" variant="outline" onClick={() => navigate({ name: 'browse' })}>
            {copy.publish.keepBrowsing}
          </Button>
        </div>
      </div>
    )
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => {
      if (!e[key]) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  function selectTaxonomy(nextTaxonomyId: string) {
    if (form.taxonomyId !== 'none') {
      setTaxonomyDrafts((current) => ({
        ...current,
        [form.taxonomyId]: { brand: form.brand, model: form.model, attributes: form.attributes },
      }))
    }
    const nextDraft = taxonomyDrafts[nextTaxonomyId]
    setForm((current) => ({
      ...current,
      taxonomyId: nextTaxonomyId,
      brand: nextDraft?.brand ?? '',
      model: nextDraft?.model ?? '',
      attributes: nextDraft?.attributes ?? {},
    }))
  }

  function buildPayload() {
    const priceRaw = form.price.trim()
    const oldPriceRaw = form.compareAtPrice.trim()
    const quantityRaw = form.quantity.trim()
    const selectedUnit = form.unit === CUSTOM_UNIT_VALUE ? (customUnit.trim() || 'none') : form.unit
    const stockFields = listingFormCategoryFields(form.category, oldPriceRaw, selectedUnit, quantityRaw, priceRaw, form.priceNegotiable)
    return {
      type: form.type,
      title: form.title,
      description: form.description,
      category: form.category === 'none' ? undefined : form.category,
      taxonomyId: form.taxonomyId === 'none' ? null : form.taxonomyId,
      brand: form.brand.trim() || null,
      model: form.model.trim() || null,
      attributes: Object.keys(form.attributes).length > 0 ? form.attributes : undefined,
      price: priceRaw === '' ? null : Number(priceRaw),
      ...stockFields,
      currency: form.currency,
      country: user?.country ?? 'UG',
      // Location is inherited from the seller's saved shop profile on the server.
      county: undefined,
      area: undefined,
      contactPhone: form.contactPhone,
      contactWhatsapp: form.contactWhatsapp.trim() === '' ? null : form.contactWhatsapp.trim(),
      photos: form.photos,
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErrors({})
    const payload = buildPayload()

    const parsed = listingCreateSchema.safeParse(payload)
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }

    setBusy(true)
    try {
      const { listing } = await apiPost<{ listing: Listing }>('/api/listings', parsed.data)
      await queryClient.invalidateQueries({ queryKey: ['listings'] })
      await queryClient.invalidateQueries({ queryKey: ['my-listings'] })
      toast({ title: copy.publish.publishedToast, description: copy.publish.publishedToastSub })
      navigate({ name: 'listing', id: listing.id })
    } catch (err) {
      const withFields = err as Error & { fields?: Record<string, string> }
      if (withFields.fields) setErrors(withFields.fields)
      else
        toast({
          title: copy.publish.failedToast,
          description: withFields.message,
          variant: 'destructive',
        })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" autoComplete="on">
      <Button type="button" variant="ghost" size="sm" className="-ml-2.5 gap-1 press" onClick={() => navigate({ name: 'browse' })}>
        <ArrowLeft className="size-4" aria-hidden /> Cancel
      </Button>

      <div>
        <h1 className="text-xl font-semibold tracking-tight">{copy.publish.title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{copy.publish.sub}</p>
      </div>

      <nav aria-label="Post in three steps" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <a href="#publish-product" onClick={(event) => scrollToPublishSection(event, 'publish-product')} className="shrink-0 rounded-full border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary">1. Product</a>
        <a href="#publish-details" onClick={(event) => scrollToPublishSection(event, 'publish-details')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary">2. Details & price</a>
        <a href="#publish-contact" onClick={(event) => scrollToPublishSection(event, 'publish-contact')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary">3. Customer contact</a>
      </nav>

      <section id="publish-product" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="publish-product-heading">
        <header>
          <h2 id="publish-product-heading" className="text-base font-semibold">What are you posting?</h2>
          <p className="mt-1 text-sm text-muted-foreground">Start with the product or service. Choose whether you are offering it or looking for it.</p>
        </header>

      <div className="space-y-1.5" role="group" aria-label="Listing type">
        <Label>{copy.publish.iWantTo}</Label>
        <div className="grid grid-cols-2 gap-2">
          {(['OFFER', 'REQUEST'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={form.type === t}
              onClick={() => {
                set('type', t)
                // Discounts belong to offers; clear the disabled field so a
                // stale old price never rides along with a REQUEST.
                if (t === 'REQUEST') {
                  set('compareAtPrice', '')
                  setShowCompareAtPrice(false)
                }
              }}
              className={cn(
                'press rounded-md border px-3 py-2.5 text-sm font-medium transition-colors',
                form.type === t ? 'border-primary bg-accent text-accent-foreground' : 'bg-card text-muted-foreground hover:bg-secondary',
              )}
            >
              {t === 'OFFER' ? copy.publish.sell : copy.publish.buy}
            </button>
          ))}
        </div>
      </div>

      <Field
        label={form.type === 'REQUEST' ? 'What are you looking for?' : form.category === 'other' ? 'What are you selling?' : 'What exactly?'}
        htmlFor="p-title"
        error={errors.title}
        hint={`${form.title.length}/120`}
      >
        <Input
          id="p-title"
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder={
            form.category === 'services'
              ? "e.g. Women's haircut, wedding photography, plumbing repair"
              : form.category === 'other'
              ? form.type === 'OFFER'
                ? 'e.g. perfume, spare parts, firewood'
                : 'e.g. Need a specific item or material'
              : form.type === 'OFFER'
                ? copy.publish.titlePlaceholderOffer
                : copy.publish.titlePlaceholderRequest
          }
          maxLength={120}
          required
        />
      </Field>

      <Field label="Category" htmlFor="p-category" error={errors.category}>
        <Select value={form.category} onValueChange={(v) => {
          const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
          if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
            const suggestedUnit = unitOptionsForCategory(v)[0]?.key
            if (suggestedUnit) set('unit', suggestedUnit)
          }
          if (form.taxonomyId !== 'none') {
            setTaxonomyDrafts((current) => ({
              ...current,
              [form.taxonomyId]: { brand: form.brand, model: form.model, attributes: form.attributes },
            }))
          }
          set('category', v)
          set('taxonomyId', 'none')
          set('attributes', {})
          set('brand', '')
          set('model', '')
        }}>
          <SelectTrigger id="p-category" aria-invalid={Boolean(errors.category)}>
            <SelectValue placeholder="Choose a category" />
          </SelectTrigger>
          <SelectContent className="max-h-64">
            {CATEGORIES.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}
                <span className="ml-1.5 text-xs text-muted-foreground">({c.examples})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {taxonomyGroupOptions.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Product group" htmlFor="p-taxonomy-group">
            <Select value={selectedTaxonomyGroup} onValueChange={(v) => {
              const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
              if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
                const suggestedUnit = unitOptionsForCategory(form.category, v)[0]?.key
                if (suggestedUnit) set('unit', suggestedUnit)
              }
              selectTaxonomy(v)
            }}>
              <SelectTrigger id="p-taxonomy-group"><SelectValue placeholder="Choose a product group" /></SelectTrigger>
              <SelectContent>
                {taxonomyGroupOptions.map((node) => <SelectItem key={node.id} value={node.id}>{node.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {taxonomyTypeOptions.length > 0 ? (
            <Field label="Product type" htmlFor="p-taxonomy-type">
              <Select value={selectedTaxonomyType} onValueChange={(v) => {
                const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
                if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
                  const suggestedUnit = unitOptionsForCategory(form.category, v)[0]?.key
                  if (suggestedUnit) set('unit', suggestedUnit)
                }
                selectTaxonomy(v)
              }}>
                <SelectTrigger id="p-taxonomy-type"><SelectValue placeholder="Choose a product type" /></SelectTrigger>
                <SelectContent>
                  {taxonomyTypeOptions.map((node) => <SelectItem key={node.id} value={node.id}>{node.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}

      {selectedTaxonomyAttributes.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {selectedTaxonomyAttributes.map((attribute) => {
            if (attribute.key === 'brand' || attribute.key === 'model') {
              const value = form[attribute.key]
              return (
                <Field key={attribute.key} label={attribute.label} htmlFor={`p-${attribute.key}`}>
                  <Input id={`p-${attribute.key}`} list={attribute.key === 'brand' && attribute.options?.length ? 'p-brand-options' : undefined} value={value} autoComplete="off" onChange={(e) => set(attribute.key as 'brand' | 'model', e.target.value)} maxLength={attribute.key === 'brand' ? 80 : 100} />
                  {attribute.key === 'brand' && attribute.options?.length ? <datalist id="p-brand-options">{attribute.options.map((option) => <option key={option} value={option} />)}</datalist> : null}
                </Field>
              )
            }
            const value = form.attributes[attribute.key]
            if (attribute.type === 'enum' && attribute.options) {
              return (
                <Field key={attribute.key} label={attribute.label} htmlFor={`p-attr-${attribute.key}`}>
                  <Select value={typeof value === 'string' ? value : 'none'} onValueChange={(v) => set('attributes', { ...form.attributes, [attribute.key]: v })}>
                    <SelectTrigger id={`p-attr-${attribute.key}`}><SelectValue placeholder={`Choose ${attribute.label.toLowerCase()}`} /></SelectTrigger>
                    <SelectContent>
                      {attribute.options.map((option) => <SelectItem key={option} value={option}>{option.replaceAll('_', ' ')}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              )
            }
            if (attribute.type === 'boolean') {
              return (
                <label key={attribute.key} className="flex items-center gap-2 self-end rounded-md border px-3 py-2.5 text-sm">
                  <Checkbox checked={value === true} onCheckedChange={(checked) => set('attributes', { ...form.attributes, [attribute.key]: checked === true })} />
                  {attribute.label}
                </label>
              )
            }
            return (
              <Field key={attribute.key} label={attribute.label} htmlFor={`p-attr-${attribute.key}`}>
                <Input
                  id={`p-attr-${attribute.key}`}
                  type={attribute.type === 'number' ? 'number' : 'text'}
                  list={attribute.type === 'text' && attribute.options?.length ? `p-attr-options-${attribute.key}` : undefined}
                  value={value === undefined ? '' : String(value)}
                  maxLength={attribute.type === 'text' ? 120 : undefined}
                  onChange={(e) => {
                    const nextAttributes = { ...form.attributes }
                    if (e.target.value.trim() === '') delete nextAttributes[attribute.key]
                    else nextAttributes[attribute.key] = attribute.type === 'number' ? Number(e.target.value) : e.target.value
                    set('attributes', nextAttributes)
                  }}
                />
                {attribute.type === 'text' && attribute.options?.length ? (
                  <datalist id={`p-attr-options-${attribute.key}`}>
                    {attribute.options.map((option) => <option key={option} value={option} />)}
                  </datalist>
                ) : null}
              </Field>
            )
          })}
        </div>
      ) : null}

      </section>

      <section id="publish-details" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="publish-details-heading">
        <header>
          <h2 id="publish-details-heading" className="text-base font-semibold">Add useful details</h2>
          <p className="mt-1 text-sm text-muted-foreground">A clear description, real photos and an honest price help customers decide whether to contact you.</p>
        </header>

      {form.category === 'services' ? (
        <p className="rounded-md border border-primary/20 bg-accent/40 px-3 py-2.5 text-sm text-muted-foreground">Describe the service, the area you cover and what customers should expect. Leave the price empty if customers need to request a quote.</p>
      ) : null}

      <Field label="Description" htmlFor="p-desc" error={errors.description} hint={`${form.description.length}/2000`}>
        <Textarea
          id="p-desc"
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          rows={5}
          maxLength={2000}
          placeholder={
            form.type === 'OFFER'
              ? (form.category === 'services' ? 'Describe your service, experience, what is included and where you work.' : copy.publish.descPlaceholderOffer)
              : copy.publish.descPlaceholderRequest
          }
          required
        />
      </Field>

      <Field label={copy.publish.photos} htmlFor="p-photos" hint={copy.publish.photosHint}>
        <PhotoPicker value={form.photos} onChange={(photos) => set('photos', photos)} max={4} />
      </Field>

      <div className="rounded-lg border bg-secondary/30 p-3.5">
        <div className={cn('grid grid-cols-1 gap-4', form.category === 'services' ? 'sm:grid-cols-1' : 'sm:grid-cols-3')}>
          <Field label={form.category === 'services' ? (form.type === 'OFFER' ? 'Price / starting price' : 'Budget / maximum budget') : form.type === 'OFFER' ? copy.common.price : copy.common.budget} htmlFor="p-price" error={errors.price}>
            <div className="flex gap-2">
              <Input
                id="p-price"
                type="number"
                inputMode="numeric"
                min={0}
                step="1"
                value={form.price}
                onChange={(e) => set('price', e.target.value)}
                placeholder={form.category === 'services' ? 'Leave empty to request a quote' : 'Leave empty if negotiable'}
                className="flex-1"
              />
              {/* Native select: opens the phone's own picker, easiest for everyone. */}
              <span aria-label="Currency" className="inline-flex h-9 shrink-0 items-center rounded-md border border-input bg-secondary/40 px-3 text-sm font-medium">USh</span>
            </div>
          </Field>
          {form.category !== 'services' && form.type === 'OFFER' ? (
            showCompareAtPrice || form.compareAtPrice.trim() !== '' ? (
              <Field label="Old price (optional)" htmlFor="p-compare" error={errors.compareAtPrice} hint="Only shown as a discount against your current price.">
                <Input id="p-compare" type="number" inputMode="numeric" min={0} step="1" value={form.compareAtPrice} onChange={(e) => set('compareAtPrice', e.target.value)} placeholder="e.g. 30000" />
                <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => { set('compareAtPrice', ''); setShowCompareAtPrice(false) }}>Remove discount price</button>
              </Field>
            ) : (
              <button type="button" className="self-end justify-self-start rounded-md px-1 py-2 text-left text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowCompareAtPrice(true)}>Add discount price</button>
            )
          ) : null}
          {form.category !== 'services' ? (
          <>
          <Field label={copy.publish.per} htmlFor="p-unit" error={form.unit === CUSTOM_UNIT_VALUE ? undefined : errors.unit} hint={selectedUnitLabel ? `Price is for one ${selectedUnitLabel}; quantity is counted using the same unit.` : 'Choose what one price refers to, or use Custom unit.'}>
            <Select value={form.unit} onValueChange={(value) => {
              set('unit', value)
              if (value !== CUSTOM_UNIT_VALUE) setCustomUnit('')
            }}>
              <SelectTrigger id="p-unit" aria-invalid={Boolean(errors.unit)}>
                <SelectValue placeholder={copy.publish.unitPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not applicable</SelectItem>
                {unitOptions.map((unit) => (
                  <SelectItem key={unit.key} value={unit.key}>
                    per {unit.label}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM_UNIT_VALUE}>Custom unit</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {form.unit === CUSTOM_UNIT_VALUE ? (
            <Field label="Custom unit name" htmlFor="p-custom-unit" error={errors.unit} hint="Use a short name, such as serving or bundle.">
              <Input
                id="p-custom-unit"
                value={customUnit}
                onChange={(event) => {
                  setCustomUnit(event.target.value)
                  set('unit', CUSTOM_UNIT_VALUE)
                }}
                maxLength={20}
                placeholder="e.g. serving"
              />
            </Field>
          ) : null}
          </>
          ) : null}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <Checkbox checked={form.priceNegotiable || (form.category === 'services' && form.price.trim() === '')} onCheckedChange={(v) => set('priceNegotiable', v === true)} />
          {form.category === 'services' ? (form.type === 'OFFER' ? 'Price is negotiable or quote required' : 'Budget is flexible') : copy.publish.priceNegotiable}
        </label>
      </div>

      <div className={cn('grid grid-cols-1 gap-4', form.category === 'services' ? 'sm:grid-cols-1' : 'sm:grid-cols-2')}>
        {form.category !== 'services' ? (
        <Field label={copy.publish.quantity} htmlFor="p-qty" error={errors.quantity} hint={selectedUnitLabel ? `Enter the quantity in ${selectedUnitLabel}.` : 'Choose a price unit above to make this quantity clear.'}>
          <Input
            id="p-qty"
            type="number"
            inputMode="decimal"
            min={quantityStep}
            step={quantityStep}
            value={form.quantity}
            onChange={(e) => set('quantity', e.target.value)}
            placeholder="e.g. 500"
          />
        </Field>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Product location uses your shop profile.
          {' '}<a href="/#/account" className="font-medium text-primary underline-offset-4 hover:underline">Edit shop location</a>
        </p>
        </div>

      </section>

      <section id="publish-contact" className="scroll-mt-24 space-y-3 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="publish-contact-heading">
        <header>
          <h2 id="publish-contact-heading" className="text-base font-semibold">How can customers reach you?</h2>
          <p className="mt-1 text-sm text-muted-foreground">Use the number where you can respond to genuine customer enquiries.</p>
        </header>
      <div className="rounded-lg border bg-secondary/30 p-3.5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={copy.publish.contactPhone} htmlFor="p-phone" error={errors.contactPhone}>
            <Input
              id="p-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              value={form.contactPhone}
              onChange={(e) => set('contactPhone', e.target.value)}
              placeholder="0712 345 678"
              required
            />
          </Field>
          <Field label={copy.publish.whatsapp} htmlFor="p-wa" error={errors.contactWhatsapp} hint={copy.publish.whatsappHint}>
            <Input
              id="p-wa"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              value={form.contactWhatsapp}
              onChange={(e) => set('contactWhatsapp', e.target.value)}
              placeholder="0712 345 678"
            />
          </Field>
        </div>
      </div>
      </section>

      {errors._ ? (
        <p role="alert" className="text-sm text-destructive">
          {errors._}
        </p>
      ) : null}

      <div className="flex gap-2 pb-2">
        <Button type="submit" disabled={busy} className="mudaala-money-cta press flex-1 sm:flex-none sm:px-8">
          {busy ? copy.publish.submitting : copy.publish.submit}
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate({ name: 'browse' })} disabled={busy} className="press">
          {copy.common.cancel}
        </Button>
      </div>
    </form>
  )
}

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string
  htmlFor: string
  error?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

// Edit an existing ACTIVE listing (owner only).
export function EditListingForm({ id }: { id: string }) {
  const { navigate } = useAppStore()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [loaded, setLoaded] = useState<Listing | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [customUnit, setCustomUnit] = useState('')
  const [taxonomyDrafts, setTaxonomyDrafts] = useState<Record<string, TaxonomyFormDraft>>({})
  const [showCompareAtPrice, setShowCompareAtPrice] = useState(false)
  const [busy, setBusy] = useState(false)
  const [variantRows, setVariantRows] = useState<VariantEditorRow[]>([])
  const selectedTaxonomyPath = form.taxonomyId !== 'none' ? taxonomyAncestors(form.taxonomyId) : []
  const selectedTaxonomyGroup = selectedTaxonomyPath[1]?.id ?? 'none'
  const selectedTaxonomyType = selectedTaxonomyPath[2]?.id ?? 'none'
  const taxonomyGroupOptions = form.category !== 'none' ? taxonomyChildren(form.category) : []
  const taxonomyTypeOptions = selectedTaxonomyGroup !== 'none' ? taxonomyChildren(selectedTaxonomyGroup) : []
  const selectedTaxonomyAttributes = form.taxonomyId !== 'none' ? [...(findTaxonomyNode(form.taxonomyId)?.attributes ?? [])] : []

  useEffect(() => {
    apiGet<{ listing: Listing }>(`/api/listings/${id}`)
      .then(({ listing }) => {
        setLoaded(listing)
        setShowCompareAtPrice(listing.compareAtPrice !== null && listing.compareAtPrice !== undefined)
        setCustomUnit(listing.unit && !UNIT_KEYS.includes(listing.unit) ? listing.unit : '')
        setVariantRows((listing.variants ?? []).map((variant) => ({
          key: crypto.randomUUID(),
          label: variant.label,
          options: variant.options,
          sku: variant.sku ?? '',
          price: variant.price === null ? '' : String(variant.price),
          stockQuantity: variant.stockQuantity === null ? '' : String(variant.stockQuantity),
          trackInventory: variant.trackInventory,
          availabilityStatus: variant.availabilityStatus,
          photos: variant.photos ?? [],
        })))
        setForm({
          type: listing.type,
          title: listing.title,
          description: listing.description,
          category: listing.category,
          taxonomyId: listing.taxonomyId ?? 'none',
          brand: listing.brand ?? '',
          model: listing.model ?? '',
          attributes: listing.attributes ?? {},
          price: listing.price === null ? '' : String(listing.price),
          compareAtPrice: listing.type === 'OFFER' && listing.compareAtPrice !== null && listing.compareAtPrice !== undefined ? String(listing.compareAtPrice) : '',
          currency: listing.currency ?? 'UGX',
          priceNegotiable: listing.priceNegotiable,
          unit: listing.unit === null ? 'none' : UNIT_KEYS.includes(listing.unit) ? listing.unit : CUSTOM_UNIT_VALUE,
          quantity: listing.quantity === null ? '' : String(listing.quantity),
          county: listing.county,
          area: listing.area ?? '',
          contactPhone: listing.contactPhone,
          contactWhatsapp: listing.contactWhatsapp ?? '',
          photos: listing.photos ?? [],
        })
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Could not load listing'))
  }, [id])

  const unitOptions = useMemo(() => unitOptionsForCategory(form.category, form.taxonomyId), [form.category, form.taxonomyId])
  const selectedUnitLabel = form.unit === CUSTOM_UNIT_VALUE ? customUnit.trim() : form.unit !== 'none' ? unitLabel(form.unit) : ''
  const selectedUnitForQuantity = form.unit === CUSTOM_UNIT_VALUE ? customUnit.trim() || null : form.unit !== 'none' ? form.unit : null
  const quantityStep = quantityStepForUnit(selectedUnitForQuantity)

  if (loadError) {
    return <ErrorState message={loadError} onRetry={() => window.location.reload()} />
  }
  if (!loaded) {
    return <ListingListSkeleton count={3} />
  }
  if (loaded.status !== 'ACTIVE') {
    return (
      <div className="rounded-lg border bg-card p-6 text-center">
        <h1 className="text-lg font-semibold">This listing is {loaded.status.toLowerCase()}</h1>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Reactivate it from My Listings before editing its details.</p>
        <Button className="mt-4" onClick={() => navigate({ name: 'my-listings' })}>
          Go to My Listings
        </Button>
      </div>
    )
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => {
      if (!e[key]) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  function selectTaxonomy(nextTaxonomyId: string) {
    if (form.taxonomyId !== 'none') {
      setTaxonomyDrafts((current) => ({
        ...current,
        [form.taxonomyId]: { brand: form.brand, model: form.model, attributes: form.attributes },
      }))
    }
    const nextDraft = taxonomyDrafts[nextTaxonomyId]
    setForm((current) => ({
      ...current,
      taxonomyId: nextTaxonomyId,
      brand: nextDraft?.brand ?? '',
      model: nextDraft?.model ?? '',
      attributes: nextDraft?.attributes ?? {},
    }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErrors({})
    const current = loaded
    if (!current) return

    const priceRaw = form.price.trim()
    const oldPriceRaw = form.compareAtPrice.trim()
    const quantityRaw = form.quantity.trim()
    const selectedUnit = form.unit === CUSTOM_UNIT_VALUE ? (customUnit.trim() || 'none') : form.unit
    const stockFields = listingFormCategoryFields(form.category, oldPriceRaw, selectedUnit, quantityRaw, priceRaw, form.priceNegotiable)
    const payload = {
      title: form.title,
      description: form.description,
      category: form.category === 'none' ? undefined : form.category,
      taxonomyId: form.taxonomyId === 'none' ? null : form.taxonomyId,
      brand: form.brand.trim() || null,
      model: form.model.trim() || null,
      attributes: form.attributes,
      price: priceRaw === '' ? null : Number(priceRaw),
      ...stockFields,
      currency: form.currency,
      county: form.county === 'none' ? undefined : form.county,
      area: form.area.trim() === '' ? null : form.area.trim(),
      contactPhone: form.contactPhone,
      contactWhatsapp: form.contactWhatsapp.trim() === '' ? null : form.contactWhatsapp.trim(),
      photos: form.photos,
      variants: variantRows.map((row) => ({
        label: row.label.trim(),
        options: row.options,
        sku: row.sku.trim() || null,
        price: row.price.trim() ? Number(row.price) : null,
        stockQuantity: row.stockQuantity.trim() ? Number(row.stockQuantity) : null,
        trackInventory: row.trackInventory,
        availabilityStatus: row.availabilityStatus,
        photos: row.photos,
      })),
    }

    const parsed = listingCreateSchema.safeParse({ ...payload, type: current.type })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    const variantsParsed = listingVariantsSchema.safeParse(payload.variants)
    if (!variantsParsed.success) {
      setErrors(fieldErrors(variantsParsed.error))
      return
    }

    setBusy(true)
    try {
      await apiPatch(`/api/listings/${id}`, payload)
      await queryClient.invalidateQueries({ queryKey: ['listings'] })
      await queryClient.invalidateQueries({ queryKey: ['listing', id] })
      await queryClient.invalidateQueries({ queryKey: ['my-listings'] })
      toast({ title: 'Listing updated' })
      navigate({ name: 'listing', id })
    } catch (err) {
      const withFields = err as Error & { fields?: Record<string, string> }
      if (withFields.fields) setErrors(withFields.fields)
      else toast({ title: 'Could not save changes', description: withFields.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Button type="button" variant="ghost" size="sm" className="-ml-2.5 gap-1" onClick={() => navigate({ name: 'listing', id })}>
        <ArrowLeft className="size-4" aria-hidden /> Back to listing
      </Button>
      <h1 className="text-xl font-semibold tracking-tight">{copy.publish.editTitle}</h1>

      <nav aria-label="Edit in three steps" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <a href="#edit-product" className="shrink-0 rounded-full border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary">1. Product</a>
        <a href="#edit-content" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary">2. Description & photos</a>
        <a href="#edit-details" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary">3. Price & location</a>
      </nav>

      <section id="edit-product" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="edit-product-heading">
        <header><h2 id="edit-product-heading" className="text-base font-semibold">Product information</h2><p className="mt-1 text-sm text-muted-foreground">Keep the title and category accurate so customers can find the right item.</p></header>

      <Field label="Title" htmlFor="e-title" error={errors.title} hint={`${form.title.length}/120`}>
        <Input id="e-title" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={120} required />
      </Field>

      <Field label="Category" htmlFor="e-category" error={errors.category}>
        <Select value={form.category} onValueChange={(v) => {
          const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
          if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
            const suggestedUnit = unitOptionsForCategory(v)[0]?.key
            if (suggestedUnit) set('unit', suggestedUnit)
          }
          if (form.taxonomyId !== 'none') {
            setTaxonomyDrafts((current) => ({
              ...current,
              [form.taxonomyId]: { brand: form.brand, model: form.model, attributes: form.attributes },
            }))
          }
          set('category', v)
          set('taxonomyId', 'none')
          set('attributes', {})
          set('brand', '')
          set('model', '')
        }}>
          <SelectTrigger id="e-category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-64">
            {CATEGORIES.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {taxonomyGroupOptions.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Product group" htmlFor="e-taxonomy-group">
            <Select value={selectedTaxonomyGroup} onValueChange={(v) => {
              const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
              if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
                const suggestedUnit = unitOptionsForCategory(form.category, v)[0]?.key
                if (suggestedUnit) set('unit', suggestedUnit)
              }
              selectTaxonomy(v)
            }}>
              <SelectTrigger id="e-taxonomy-group"><SelectValue placeholder="Choose a product group" /></SelectTrigger>
              <SelectContent>
                {taxonomyGroupOptions.map((node) => <SelectItem key={node.id} value={node.id}>{node.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {taxonomyTypeOptions.length > 0 ? (
            <Field label="Product type" htmlFor="e-taxonomy-type">
              <Select value={selectedTaxonomyType} onValueChange={(v) => {
                const previousSuggestedUnit = unitOptionsForCategory(form.category, form.taxonomyId)[0]?.key
                if (form.unit === 'none' || form.unit === previousSuggestedUnit) {
                  const suggestedUnit = unitOptionsForCategory(form.category, v)[0]?.key
                  if (suggestedUnit) set('unit', suggestedUnit)
                }
                selectTaxonomy(v)
              }}>
                <SelectTrigger id="e-taxonomy-type"><SelectValue placeholder="Choose a product type" /></SelectTrigger>
                <SelectContent>
                  {taxonomyTypeOptions.map((node) => <SelectItem key={node.id} value={node.id}>{node.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}

      {selectedTaxonomyAttributes.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {selectedTaxonomyAttributes.map((attribute) => {
            if (attribute.key === 'brand' || attribute.key === 'model') {
              return (
                <Field key={attribute.key} label={attribute.label} htmlFor={`e-${attribute.key}`}>
                  <Input id={`e-${attribute.key}`} list={attribute.key === 'brand' && attribute.options?.length ? 'e-brand-options' : undefined} value={form[attribute.key]} autoComplete="off" onChange={(event) => set(attribute.key as 'brand' | 'model', event.target.value)} maxLength={attribute.key === 'brand' ? 80 : 100} />
                  {attribute.key === 'brand' && attribute.options?.length ? <datalist id="e-brand-options">{attribute.options.map((option) => <option key={option} value={option} />)}</datalist> : null}
                </Field>
              )
            }
            const value = form.attributes[attribute.key]
            if (attribute.type === 'enum' && attribute.options) {
              return (
                <Field key={attribute.key} label={attribute.label} htmlFor={`e-attr-${attribute.key}`}>
                  <Select value={typeof value === 'string' ? value : 'none'} onValueChange={(v) => set('attributes', { ...form.attributes, [attribute.key]: v })}>
                    <SelectTrigger id={`e-attr-${attribute.key}`}><SelectValue placeholder={`Choose ${attribute.label.toLowerCase()}`} /></SelectTrigger>
                    <SelectContent>
                      {attribute.options.map((option) => <SelectItem key={option} value={option}>{option.replaceAll('_', ' ')}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              )
            }
            if (attribute.type === 'boolean') {
              return (
                <label key={attribute.key} className="flex items-center gap-2 self-end rounded-md border px-3 py-2.5 text-sm">
                  <Checkbox checked={value === true} onCheckedChange={(checked) => set('attributes', { ...form.attributes, [attribute.key]: checked === true })} />
                  {attribute.label}
                </label>
              )
            }
            return (
              <Field key={attribute.key} label={attribute.label} htmlFor={`e-attr-${attribute.key}`}>
                <Input
                  id={`e-attr-${attribute.key}`}
                  type={attribute.type === 'number' ? 'number' : 'text'}
                  list={attribute.type === 'text' && attribute.options?.length ? `e-attr-options-${attribute.key}` : undefined}
                  value={value === undefined ? '' : String(value)}
                  maxLength={attribute.type === 'text' ? 120 : undefined}
                  onChange={(event) => {
                    const nextAttributes = { ...form.attributes }
                    if (event.target.value.trim() === '') delete nextAttributes[attribute.key]
                    else nextAttributes[attribute.key] = attribute.type === 'number' ? Number(event.target.value) : event.target.value
                    set('attributes', nextAttributes)
                  }}
                />
                {attribute.type === 'text' && attribute.options?.length ? (
                  <datalist id={`e-attr-options-${attribute.key}`}>
                    {attribute.options.map((option) => <option key={option} value={option} />)}
                  </datalist>
                ) : null}
              </Field>
            )
          })}
        </div>
      ) : null}

      </section>

      <section id="edit-content" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="edit-content-heading">
        <header><h2 id="edit-content-heading" className="text-base font-semibold">Description and photos</h2><p className="mt-1 text-sm text-muted-foreground">Explain the condition and what is included. Use current, real photos.</p></header>

      {form.category === 'services' ? (
        <p className="rounded-md border border-primary/20 bg-accent/40 px-3 py-2.5 text-sm text-muted-foreground">Describe the service, the area you cover and what customers should expect. Leave the price empty if customers need to request a quote.</p>
      ) : null}

      <Field label="Description" htmlFor="e-desc" error={errors.description} hint={`${form.description.length}/2000`}>
        <Textarea id="e-desc" value={form.description} onChange={(e) => set('description', e.target.value)} rows={5} maxLength={2000} required />
      </Field>

      {loaded.type === 'OFFER' ? (
        <section className="space-y-3 rounded-lg border bg-secondary/25 p-3.5" aria-label="Product options">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Product options</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Add sizes, colours, storage, materials or any combination. Leave this empty for a product with one standard option.</p>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={variantRows.length >= 100} onClick={() => setVariantRows((rows) => [...rows, {
              key: crypto.randomUUID(), label: '', options: {}, sku: '', price: '', stockQuantity: '', trackInventory: false,
              availabilityStatus: 'UNKNOWN', photos: [],
            }])}>Add option</Button>
          </div>
          {variantRows.map((row, index) => (
            <div key={row.key} className="space-y-3 rounded-md border bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">OPTION {index + 1}</p>
                <button type="button" className="text-xs text-destructive" onClick={() => setVariantRows((rows) => rows.filter((item) => item.key !== row.key))}>Remove</button>
              </div>
              <Field label="Display label" htmlFor={`variant-label-${row.key}`} hint="Shown to customers when they choose this option.">
                <Input id={`variant-label-${row.key}`} value={row.label} placeholder="e.g. Black · 256 GB" onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, label: e.target.value } : item))} maxLength={120} />
              </Field>
              <div className="space-y-2 rounded-md border border-dashed p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">What makes this option different?</p>
                    <p className="text-xs text-muted-foreground">Add details such as Colour → Black or Size → Medium.</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setVariantRows((rows) => rows.map((item) => {
                    if (item.key !== row.key) return item
                    let nextName = 'Option ' + (Object.keys(item.options).length + 1)
                    let suffix = 2
                    while (Object.keys(item.options).some((name) => name.toLowerCase() === nextName.toLowerCase())) {
                      nextName = 'Option ' + suffix++
                    }
                    return { ...item, options: { ...item.options, [nextName]: '' } }
                  }))}>Add detail</Button>
                </div>
                {Object.entries(row.options).map(([name, value], detailIndex) => (
                  <div key={detailIndex} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] items-end gap-2">
                    <Field label="Detail" htmlFor={`variant-detail-name-${row.key}-${detailIndex}`}>
                      <Input id={`variant-detail-name-${row.key}-${detailIndex}`} list={`variant-detail-suggestions-${row.key}`} value={name} onChange={(e) => {
                        const nextName = e.target.value
                        setVariantRows((rows) => rows.map((item) => {
                          if (item.key !== row.key) return item
                          if (Object.keys(item.options).some((existing) => existing !== name && existing.toLowerCase() === nextName.trim().toLowerCase())) return item
                          const options = { ...item.options }
                          delete options[name]
                          options[nextName] = value
                          return { ...item, options }
                        }))
                      }} maxLength={60} />
                    </Field>
                    <Field label="Value" htmlFor={`variant-detail-value-${row.key}-${detailIndex}`}>
                      <Input id={`variant-detail-value-${row.key}-${detailIndex}`} value={value} onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, options: { ...item.options, [name]: e.target.value } } : item))} maxLength={80} />
                    </Field>
                    <button type="button" className="mb-1 text-xs text-destructive" aria-label={`Remove ${name || 'detail'}`} onClick={() => setVariantRows((rows) => rows.map((item) => {
                      if (item.key !== row.key) return item
                      const options = { ...item.options }
                      delete options[name]
                      return { ...item, options }
                    }))}>Remove</button>
                  </div>
                ))}
                <datalist id={`variant-detail-suggestions-${row.key}`}>
                  {['Colour', 'Size', 'Storage', 'Material', 'Fit', 'Pack size', 'Weight', 'Volume', 'Model', 'Flavour', 'Style'].map((name) => <option key={name} value={name} />)}
                </datalist>
                {Object.keys(row.options).length === 0 ? <p className="text-xs text-muted-foreground">No details added yet.</p> : null}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field label="SKU (optional)" htmlFor={`variant-sku-${row.key}`}>
                  <Input id={`variant-sku-${row.key}`} value={row.sku} onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, sku: e.target.value } : item))} maxLength={64} autoComplete="off" />
                </Field>
                <Field label={`Price (${form.currency}) · blank uses product price`} htmlFor={`variant-price-${row.key}`}>
                  <Input id={`variant-price-${row.key}`} type="number" inputMode="numeric" min="1" max="100000000" step="1" value={row.price} onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, price: e.target.value } : item))} />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={row.trackInventory} onCheckedChange={(checked) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, trackInventory: checked === true } : item))} />
                Track seller-reported quantity for this option
              </label>
              {row.trackInventory ? (
                <Field label={`Units in stock (${selectedUnitLabel || 'product unit'})`} htmlFor={`variant-stock-${row.key}`}>
                  <Input id={`variant-stock-${row.key}`} type="number" inputMode="decimal" min="0" step={quantityStep} value={row.stockQuantity} onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, stockQuantity: e.target.value } : item))} />
                  <p className="text-xs text-muted-foreground">This option count is separate from your private stock and sales records.</p>
                </Field>
              ) : null}
              <Field label="Availability (seller reported)" htmlFor={`variant-status-${row.key}`}>
                <select id={`variant-status-${row.key}`} value={row.availabilityStatus} onChange={(e) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, availabilityStatus: e.target.value as VariantEditorRow['availabilityStatus'] } : item))} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="UNKNOWN">Not confirmed</option>
                  <option value="IN_STOCK">In stock</option>
                  <option value="AVAILABLE_ON_ORDER">Available on order</option>
                  <option value="OUT_OF_STOCK">Out of stock</option>
                </select>
              </Field>
              <Field label="Option photos" htmlFor={`variant-photos-${row.key}`} hint="Optional · up to 4">
                <PhotoPicker value={row.photos} onChange={(photos) => setVariantRows((rows) => rows.map((item) => item.key === row.key ? { ...item, photos } : item))} max={4} />
              </Field>
            </div>
          ))}
        </section>
      ) : null}

      <Field label="Photos" htmlFor="e-photos" hint="Real photos get more calls">
        <PhotoPicker value={form.photos} onChange={(photos) => set('photos', photos)} max={4} />
      </Field>

      </section>

      <section id="edit-details" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="edit-details-heading">
        <header><h2 id="edit-details-heading" className="text-base font-semibold">Price, availability and location</h2><p className="mt-1 text-sm text-muted-foreground">Confirm your current price, stock and the area where customers can find you.</p></header>

      <div className={cn('grid grid-cols-1 gap-4', form.category === 'services' ? 'sm:grid-cols-1' : 'sm:grid-cols-3')}>
        <Field label={form.category === 'services' ? (loaded.type === 'OFFER' ? 'Price / starting price' : 'Budget / maximum budget') : 'Price'} htmlFor="e-price" error={errors.price}>
          <div className="flex gap-2">
            <Input
              id="e-price"
              type="number"
              inputMode="numeric"
              min={0}
              step="1"
              value={form.price}
              onChange={(e) => set('price', e.target.value)}
              className="flex-1"
            />
            <span aria-label="Currency" className="inline-flex h-9 shrink-0 items-center rounded-md border border-input bg-secondary/40 px-3 text-sm font-medium">USh</span>
          </div>
        </Field>
        {loaded.type === 'OFFER' && form.category !== 'services' ? (
          showCompareAtPrice || form.compareAtPrice.trim() !== '' ? (
            <Field label="Old price (optional)" htmlFor="e-compare" error={errors.compareAtPrice} hint="Only shown as a discount against your current price.">
              <Input id="e-compare" type="number" inputMode="numeric" min={0} step="1" value={form.compareAtPrice} onChange={(e) => set('compareAtPrice', e.target.value)} placeholder="e.g. 30000" />
              <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => { set('compareAtPrice', ''); setShowCompareAtPrice(false) }}>Remove discount price</button>
            </Field>
          ) : (
            <button type="button" className="self-end justify-self-start rounded-md px-1 py-2 text-left text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowCompareAtPrice(true)}>Add discount price</button>
          )
        ) : null}
        {form.category !== 'services' ? (
        <>
        <Field label="Per" htmlFor="e-unit" error={form.unit === CUSTOM_UNIT_VALUE ? undefined : errors.unit} hint={selectedUnitLabel ? `Price is for one ${selectedUnitLabel}; quantity is counted using the same unit.` : 'Choose what one price refers to, or use Custom unit.'}>
          <Select value={form.unit} onValueChange={(value) => {
            set('unit', value)
            if (value !== CUSTOM_UNIT_VALUE) setCustomUnit('')
          }}>
            <SelectTrigger id="e-unit" aria-invalid={Boolean(errors.unit)}>
              <SelectValue placeholder="Unit" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not applicable</SelectItem>
              {unitOptions.map((unit) => (
                <SelectItem key={unit.key} value={unit.key}>
                  per {unit.label}
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM_UNIT_VALUE}>Custom unit</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {form.unit === CUSTOM_UNIT_VALUE ? (
          <Field label="Custom unit name" htmlFor="e-custom-unit" error={errors.unit} hint="Use a short name, such as serving or bundle.">
            <Input
              id="e-custom-unit"
              value={customUnit}
              onChange={(event) => {
                setCustomUnit(event.target.value)
                set('unit', CUSTOM_UNIT_VALUE)
              }}
              maxLength={20}
              placeholder="e.g. serving"
            />
          </Field>
        ) : null}
        </>
        ) : null}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={form.priceNegotiable || (form.category === 'services' && form.price.trim() === '')} onCheckedChange={(v) => set('priceNegotiable', v === true)} />
        {form.category === 'services' ? (loaded.type === 'OFFER' ? 'Price is negotiable or quote required' : 'Budget is flexible') : 'Price is negotiable'}
      </label>

      <div className={cn('grid grid-cols-1 gap-4', form.category === 'services' ? 'sm:grid-cols-1' : 'sm:grid-cols-2')}>
        {form.category !== 'services' ? (
        <Field label="Quantity available" htmlFor="e-qty" error={errors.quantity} hint={selectedUnitLabel ? `Enter the quantity in ${selectedUnitLabel}.` : 'Choose a price unit above to make this quantity clear.'}>
          <Input
            id="e-qty"
            type="number"
            inputMode="decimal"
            min={quantityStep}
            step={quantityStep}
            value={form.quantity}
            onChange={(e) => set('quantity', e.target.value)}
          />
        </Field>
        ) : null}
        <Field label="District / Region" htmlFor="e-county" error={errors.county}>
          <Select value={form.county} onValueChange={(v) => set('county', v)}>
            <SelectTrigger id="e-county">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {countryDef(loaded.country ?? 'UG').locations.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label="Area / town (optional)" htmlFor="e-area" error={errors.area}>
        <Input id="e-area" value={form.area} onChange={(e) => set('area', e.target.value)} maxLength={80} />
      </Field>

      </section>

      {errors._ ? (
        <p role="alert" className="text-sm text-destructive">
          {errors._}
        </p>
      ) : null}

      <div className="flex gap-2 pb-2">
        <Button type="submit" disabled={busy} className="press">
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate({ name: 'listing', id })} disabled={busy} className="press">
          Cancel
        </Button>
      </div>
    </form>
  )
}
