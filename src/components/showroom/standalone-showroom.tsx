'use client'

import Image from 'next/image'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { getShowroomTemplate } from '@/lib/showroom/templates'
import { calculateUnitPrice, formatUgx, resolveMerchandisingGrammar, type MerchandisingGrammar, type MerchandisingGrammarId } from '@/lib/showroom/merchandising-grammar'
import { addToBasket, basketSubtotal, setLineQty, useBasket } from '@/lib/basket'

type Product = {
  id: string; title: string; description: string; category: string; brand: string | null
  model: string | null; imageRoles: Record<string, string>; price: number | null; compareAtPrice: number | null; currency: string
  priceNegotiable: boolean; availabilityStatus: string; photos: string[]
  unit: string | null
  priceTiers: { minQuantity: number; maxQuantity: number | null; unitPrice: number; currency: string }[]
  typedAttributes: { key: string; label: string; valueType: string; textValue: string | null; numericValue: number | null; booleanValue: boolean | null; unit: string | null; displayOrder: number }[]
  variants: { label: string; options: Record<string, unknown>; stockQuantity: number | null; trackInventory: boolean; availabilityStatus: string }[]
}
type Section = { heading?: string; body?: string; photoUrl?: string | null }
type Payload = {
  showroom: {
    id: string; slug: string; templateId: string; templateVersion: number; title: string
    headline: string | null; introduction: string | null; story: string | null
    logoUrl: string | null; primaryColor: string | null; accentColor: string | null
    coverPhotoUrl: string | null; photos: string[]; sections: Section[]
  }
  shop: {
    id: string; name: string; logoUrl: string | null; category: string | null
    description: string | null; area: string | null; county: string | null
    hours: string | null
    phone: string; whatsapp: string | null
    shopCode: string | null; websiteUrl: string | null
  }
  products: Product[]
  categoryGrammars: { categoryKey: string; grammarId: string; source: string; confirmedAt: string | null }[]
}

const surfaces: Record<string, string> = {
  paper: 'bg-[#f5f0e7] text-[#292820]', chalk: 'bg-[#f8f8f5] text-[#20221e]',
  sand: 'bg-[#e9dfcf] text-[#302c25]', ink: 'bg-[#171916] text-[#f5f0e7]',
  clay: 'bg-[#efe3d9] text-[#332820]', stone: 'bg-[#e7e6e0] text-[#252722]',
}
const accents: Record<string, string> = {
  leaf: '#47734d', mango: '#e5a52f', copper: '#a66c4c',
  cobalt: '#345d9b', terracotta: '#b76d51', mono: '#77766f',
}

const templateHeroClasses: Record<string, string> = {
  'atelier-edit': 'grid gap-8 md:grid-cols-[.72fr_1.28fr] md:items-end md:gap-16',
  'the-collection': 'grid gap-5 md:grid-cols-[1fr_1fr] md:items-start',
  'object-study': 'grid gap-8 md:grid-cols-[.55fr_1.45fr] md:items-center',
  'daily-goods': 'grid gap-6 border-y border-current/15 py-8 md:grid-cols-[1fr_.8fr] md:items-end',
  'maison-noir': 'grid gap-10 md:grid-cols-[.8fr_1.2fr] md:items-center',
  'new-wave': 'grid gap-5 md:grid-cols-[1.25fr_.75fr] md:items-end',
  'the-brand-story': 'grid gap-8 md:grid-cols-[.9fr_1.1fr] md:items-center',
  'market-day': 'grid gap-5 md:grid-cols-[1fr_1fr] md:items-stretch',
  'skin-notes': 'grid gap-8 md:grid-cols-[.8fr_1.2fr] md:items-center',
  'street-uniform': 'grid gap-4 md:grid-cols-[1.35fr_.65fr] md:items-end',
  'tech-index': 'grid gap-6 border-y border-current/20 py-8 md:grid-cols-[1.1fr_.9fr] md:items-end',
  'living-spaces': 'grid gap-6 md:grid-cols-1',
  'small-treasures': 'grid gap-8 md:grid-cols-[.65fr_1.35fr] md:items-center',
  'form-and-function': 'grid gap-7 md:grid-cols-[1fr_1fr] md:items-center',
  'home-rituals': 'grid gap-8 md:grid-cols-[1.1fr_.9fr] md:items-end',
  'the-pantry': 'grid gap-6 md:grid-cols-[.85fr_1.15fr] md:items-center',
  'made-by-hand': 'mx-auto grid max-w-5xl gap-8 text-center md:grid-cols-[.8fr_1.2fr] md:items-center',
  'the-footnote': 'grid gap-7 md:grid-cols-[.9fr_1.1fr] md:items-end',
  'the-studio-shop': 'grid gap-6 md:grid-cols-[1fr_1fr] md:items-center',
  'open-shelf': 'grid gap-6 border-y border-current/15 py-8 md:grid-cols-[1fr_1fr] md:items-end',
}

const templateHeaderClasses: Record<string, string> = {
  'atelier-edit': 'border-b border-current/15 py-7',
  'maison-noir': 'border-b border-current/20 py-8',
  'new-wave': 'border-b-2 border-current py-4',
  'street-uniform': 'border-b-2 border-current py-4 uppercase',
  'tech-index': 'border-b border-current/25 font-mono',
  'the-pantry': 'border-b border-current/20 py-6',
  'made-by-hand': 'border-b border-dashed border-current/30 py-7',
  'the-footnote': 'border-b border-current/15 py-8',
}

function money(value: number | null, currency: string, negotiable: boolean) {
  if (value === null) return negotiable ? 'Price on enquiry' : 'Ask for price'
  return new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(value) + (currency === 'UGX' ? ' UGX' : ` ${currency}`)
}

function ProductCard({ product, grammar, accent, templateId, shop, basketQty, showroomSlug }: {
  product: Product; grammar: MerchandisingGrammar; accent: string; templateId: string
  shop: Payload['shop']; basketQty: number; showroomSlug: string
}) {
  const preferredImageRole = grammar.id === 'editorial' ? 'MODEL' : grammar.id === 'aisle' ? 'PACKSHOT' : grammar.id === 'specification' ? 'TECHNICAL' : 'SCENE'
  const image = product.photos.find((photo) => product.imageRoles?.[photo] === preferredImageRole) || product.photos.find((photo) => product.imageRoles?.[photo] === 'DETAIL') || product.photos[0]
  const wide = grammar.id === 'specification'
  const imageRatio = grammar.mediaRatio === '4:5' ? 'aspect-[4/5]' : grammar.mediaRatio === '3:2' ? 'aspect-[3/2]' : 'aspect-square'
  const titleStyle = templateId === 'tech-index' || grammar.id === 'specification' ? 'font-mono' : ['atelier-edit','the-collection','maison-noir','skin-notes','living-spaces','small-treasures','home-rituals','the-pantry','made-by-hand','the-footnote'].includes(templateId) ? 'font-serif' : 'font-medium'
  const eyebrow = [product.brand, product.model].filter(Boolean).join(' · ')
  const sizeVariants = grammar.id === 'editorial' ? product.variants.flatMap((variant) => {
    const sizeEntry = Object.entries(variant.options || {}).find(([key]) => key.toLowerCase() === 'size')
    if (!sizeEntry || sizeEntry[1] === null || sizeEntry[1] === undefined) return []
    const available = variant.trackInventory ? (variant.stockQuantity ?? 0) > 0 : variant.availabilityStatus !== 'OUT_OF_STOCK'
    return [{ size: String(sizeEntry[1]), available }]
  }) : []
  const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const attributes = grammar.attributeOrder.map((key) => product.typedAttributes.find((attribute) => normalized(attribute.key) === normalized(key)))
    .filter((attribute): attribute is Product['typedAttributes'][number] => Boolean(attribute))
    .slice(0, grammar.id === 'specification' ? 5 : grammar.id === 'room' ? 6 : 3)
  const pack = product.typedAttributes.find((attribute) => ['pack-size','packsize','package-size'].includes(normalized(attribute.key)) && typeof attribute.numericValue === 'number' && attribute.numericValue > 0)
  const unitPrice = grammar.id === 'aisle' && pack && product.price !== null ? calculateUnitPrice(Math.round(product.price), pack.numericValue as number) : null
  const attributeText = (attribute: Product['typedAttributes'][number]) => {
    const value = attribute.textValue ?? (attribute.numericValue !== null ? String(attribute.numericValue) : attribute.booleanValue === null ? '' : attribute.booleanValue ? 'Yes' : 'No')
    return [value, attribute.unit].filter(Boolean).join(' ')
  }
  const add = () => addToBasket({
    id: product.id, title: product.title, price: product.price, currency: product.currency, unit: product.unit,
    contactPhone: shop.phone, contactWhatsapp: shop.whatsapp, type: 'OFFER',
    user: { id: shop.id, name: shop.name, profile: { businessName: shop.name, photoUrl: shop.logoUrl } },
  })
  const actionLabel = grammar.id === 'editorial' ? 'Choose size and view' : grammar.id === 'aisle' ? 'View product' : grammar.id === 'specification' ? 'View specifications' : 'View in room'
  const [bulkQuantity, setBulkQuantity] = useState(1)
  const [roomWidth, setRoomWidth] = useState('')
  const [viewingDate, setViewingDate] = useState('')
  const [viewingTime, setViewingTime] = useState('')
  const sku = product.typedAttributes.find((attribute) => ['sku', 'part-number', 'product-code'].includes(normalized(attribute.key)))?.textValue
  const whatsappNumber = (shop.whatsapp || shop.phone || '').replace(/[^0-9]/g, '')
  const showroomUrl = 'https://mudaala.store/showroom/' + showroomSlug
  const tier = product.priceTiers.find((item) => bulkQuantity >= item.minQuantity && (item.maxQuantity === null || bulkQuantity <= item.maxQuantity))
  const bulkUnitPrice = tier?.unitPrice ?? product.price
  const bulkTotal = bulkUnitPrice === null ? null : bulkUnitPrice * bulkQuantity
  const whatsappMessage = (quantity: number, price: number | null, extra = '') =>
    `Hello, I am enquiring about ${product.title}.
SKU / reference: ${sku || product.id}
Quantity: ${quantity}
Price shown: ${price === null ? 'Please quote' : money(price, product.currency, false)} per unit
Showroom: ${showroomUrl}${extra ? '\n' + extra : ''}`
  const whatsappUrl = (message: string) => whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}` : null
  const dimension = product.typedAttributes.find((attribute) => ['width', 'width-overall', 'overall-width'].includes(normalized(attribute.key)) && attribute.numericValue !== null)
  const dimensionUnit = dimension?.unit?.toLowerCase() ?? ''
  const dimensionValue = ['m', 'cm', 'mm'].includes(dimensionUnit) ? dimension?.numericValue ?? null : null
  const roomWidthValue = Number(roomWidth)
  const roomWidthInSameUnit = dimensionUnit === 'cm' ? roomWidthValue * 100 : dimensionUnit === 'mm' ? roomWidthValue * 1000 : dimensionUnit === 'm' ? roomWidthValue : roomWidthValue
  const fitsRoom = dimensionValue !== null && roomWidth.trim() !== '' && Number.isFinite(roomWidthValue) && roomWidthInSameUnit >= dimensionValue
  return (
    <article className={`min-w-0 ${wide ? 'grid grid-cols-[minmax(88px,18%)_1fr] items-center gap-4 border-b border-current/15 py-4 sm:grid-cols-[minmax(112px,16%)_1fr]' : ''}`}>
      <a href={`/l/${encodeURIComponent(product.id)}`} className="group block min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:ring-current">
        <div className={`relative ${wide ? 'p-1' : ''} ${grammar.id === 'editorial' ? 'border-0' : 'border border-current/10'} bg-white/[0.14]`}>
          <div className={`relative overflow-hidden bg-black/[0.035] ${wide ? 'aspect-square max-w-28' : imageRatio}`}>
            {image ? <Image src={image} alt={product.title} fill unoptimized sizes={grammar.id === 'aisle' ? '(max-width: 640px) 30vw, 16vw' : '(max-width: 640px) 48vw, 25vw'} className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" /> : <div className="absolute inset-0 grid place-items-center px-3 text-center text-xs opacity-70">Product photo not supplied</div>}
            {product.availabilityStatus === 'OUT_OF_STOCK' && <span className="absolute bottom-1 left-1 bg-black/70 px-1.5 py-1 text-[9px] font-semibold uppercase text-white">Unavailable</span>}
          </div>
        </div>
        <div className={wide ? 'self-center py-2' : grammar.id === 'aisle' ? 'px-0.5 pt-2' : 'px-1 pt-3 sm:px-2 sm:pt-4'}>
          {eyebrow && <p className="text-[9px] font-semibold uppercase tracking-[.14em] opacity-65">{eyebrow}</p>}
          <h3 className={`mt-1.5 text-sm leading-snug sm:text-[15px] ${titleStyle}`}>{product.title}</h3>
          {grammar.id !== 'aisle' && product.description && <p className="mt-2 line-clamp-2 text-xs leading-5 opacity-75">{product.description}</p>}
          {sizeVariants.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Available sizes">
            {sizeVariants.map((item, index) => <span key={item.size + '-' + index} className={`min-w-8 border px-1.5 py-1 text-center text-[9px] tabular-nums ${item.available ? 'border-current/25 opacity-85' : 'border-current/10 opacity-30 line-through'}`} aria-label={`${item.size}, ${item.available ? 'available' : 'out of stock'}`}>{item.size}</span>)}
          </div>}
          {attributes.length > 0 && <dl className={`mt-2 ${grammar.id === 'specification' ? 'grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3' : 'flex flex-wrap gap-x-2 gap-y-1'}`}>
            {attributes.map((attribute) => <div key={attribute.key} className="text-[10px] leading-4 opacity-75"><dt className="inline">{attribute.label}: </dt><dd className="inline font-medium">{attributeText(attribute)}</dd></div>)}
          </dl>}
          {grammar.id === 'specification' && product.priceTiers.length > 0 && <dl className="mt-3 space-y-1 border-t border-current/15 pt-2 text-[10px] tabular-nums">
            {product.priceTiers.slice(0, 3).map((tier) => <div key={tier.minQuantity} className="flex justify-between gap-3"><dt>{tier.minQuantity}-{tier.maxQuantity ?? 'above'} units</dt><dd className="font-semibold">{formatUgx(Math.round(tier.unitPrice))}/unit</dd></div>)}
          </dl>}
          <div className={`mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 ${grammar.id === 'editorial' ? 'pt-1' : 'border-t border-current/12 pt-2'}`}>
            <p className={`tabular-nums ${grammar.id === 'editorial' ? 'text-[13px] font-normal opacity-80' : grammar.id === 'aisle' ? 'text-xs font-semibold' : 'text-sm font-semibold'}`} style={grammar.id === 'editorial' ? undefined : { color: accent }}>{money(product.price, product.currency, product.priceNegotiable)}</p>
            {unitPrice !== null && pack?.unit && <p className="w-full text-[10px] opacity-70">≈ {formatUgx(unitPrice)}/{pack.unit}</p>}
            {grammar.id !== 'aisle' && <span className="text-[9px] font-semibold uppercase tracking-[.1em] opacity-65 transition-opacity group-hover:opacity-100">{actionLabel} ↗</span>}
          </div>
        </div>
      </a>
      {grammar.id === 'specification' && product.priceTiers.length > 0 && <div className="mt-3 border-t border-current/15 pt-3">
        <p className="mb-1 text-[9px] font-semibold uppercase tracking-[.12em] opacity-65">Quantity price bands</p>
        <div className="grid grid-cols-[1fr_auto] gap-x-3 text-[10px] tabular-nums">
          {product.priceTiers.map((item, index) => <div key={item.minQuantity + '-' + index} className="contents"><span className="border-b border-current/10 py-1">{item.maxQuantity === null ? `${item.minQuantity.toLocaleString('en-UG')}+` : `${item.minQuantity.toLocaleString('en-UG')}-${item.maxQuantity.toLocaleString('en-UG')}`}</span><span className="border-b border-current/10 py-1 text-right font-semibold">{formatUgx(Math.round(item.unitPrice))} / unit</span></div>)}
        </div>
      </div>}
      {grammar.id === 'specification' && <div className="mt-3 space-y-2 border-t border-current/15 pt-3">
        <label className="flex items-center gap-2 text-xs">Order quantity
          <input type="number" min="1" max="1000000" step="1" value={bulkQuantity} onChange={(event) => setBulkQuantity(Math.max(1, Math.min(1000000, Number(event.target.value) || 1)))} className="h-10 w-24 rounded-md border border-current/25 bg-transparent px-2 tabular-nums" />
          {bulkUnitPrice !== null && <span className="text-[11px] opacity-75">{formatUgx(Math.round(bulkUnitPrice))}/unit</span>}
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold tabular-nums">Estimated total: {bulkTotal === null ? 'Request a quote' : formatUgx(Math.round(bulkTotal))}</span>{whatsappUrl(whatsappMessage(bulkQuantity, bulkUnitPrice)) ? <a href={whatsappUrl(whatsappMessage(bulkQuantity, bulkUnitPrice))!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center border border-current/35 px-3 text-[10px] font-semibold uppercase tracking-[.1em]">Request bulk quote ↗</a> : <span className="text-[10px] opacity-70">Seller contact unavailable</span>}</div>
      </div>}
      {grammar.id === 'room' && <div className="mt-3 space-y-3 border-t border-current/15 pt-3">
        {dimensionValue !== null && <div className="space-y-1"><label className="text-xs font-medium" htmlFor={`room-width-${product.id}`}>Check against your wall width (metres)</label><input id={`room-width-${product.id}`} type="number" min="0" step="any" value={roomWidth} onChange={(event) => setRoomWidth(event.target.value)} placeholder="e.g. 2.4 metres" className="h-10 w-full rounded-md border border-current/25 bg-transparent px-3 text-xs" />{roomWidth.trim() !== '' && Number.isFinite(roomWidthValue) && <p role="status" className="text-[11px] opacity-80">{fitsRoom ? `Width fits with ${(roomWidthInSameUnit - dimensionValue).toFixed(2)} ${dimensionUnit} remaining before side clearance.` : 'This piece is wider than the wall measurement entered.'} Allow extra clearance for access and surrounding furniture.</p>}</div>}
        <div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-[11px]">Viewing date<input type="date" value={viewingDate} onChange={(event) => setViewingDate(event.target.value)} className="h-10 w-full rounded-md border border-current/25 bg-transparent px-2 text-xs" /></label><label className="space-y-1 text-[11px]">Preferred time<input type="time" value={viewingTime} onChange={(event) => setViewingTime(event.target.value)} className="h-10 w-full rounded-md border border-current/25 bg-transparent px-2 text-xs" /></label></div>
        {whatsappUrl(whatsappMessage(1, product.price, `I would like to enquire or book a viewing.${viewingDate ? ' Preferred date: ' + viewingDate : ''}${viewingTime ? ' Preferred time: ' + viewingTime : ''}`)) ? <a href={whatsappUrl(whatsappMessage(1, product.price, `I would like to enquire or book a viewing.${viewingDate ? ' Preferred date: ' + viewingDate : ''}${viewingTime ? ' Preferred time: ' + viewingTime : ''}`))!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center border border-current/35 px-3 text-[10px] font-semibold uppercase tracking-[.1em]">Enquire / book viewing ↗</a> : <span className="text-[10px] opacity-70">Seller contact unavailable</span>}
      </div>}
      {grammar.id === 'aisle' && <div className="mt-2 flex min-h-11 items-center justify-between gap-2" aria-label={`Quantity for ${product.title}`}>
        {product.availabilityStatus === 'OUT_OF_STOCK' ? <span className="text-[10px] font-medium opacity-65">Out of stock</span> : basketQty > 0 ? <>
          <button type="button" aria-label={`Remove one ${product.title}`} onClick={() => setLineQty(shop.id, product.id, basketQty - 1)} className="size-11 rounded-full border border-current/25 text-lg">−</button>
          <span className="min-w-5 text-center text-xs font-semibold tabular-nums">{basketQty}</span>
          <button type="button" aria-label={`Add one ${product.title}`} onClick={add} className="size-11 rounded-full border border-current/25 text-lg">+</button>
        </> : <button type="button" onClick={add} className="min-h-11 w-full border border-current/30 px-3 text-[10px] font-semibold uppercase tracking-[.12em]">Add to basket +</button>}
      </div>}
    </article>
  )
}

function grammarGridClass(grammar: MerchandisingGrammar): string {
  switch (grammar.id) {
    case 'editorial': return 'grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-8 lg:grid-cols-4'
    case 'aisle': return 'grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-4 sm:gap-4 xl:grid-cols-6'
    case 'specification': return 'grid grid-cols-1 gap-0 xl:grid-cols-2 xl:gap-x-8'
    case 'room': return 'grid grid-cols-1 gap-8 sm:grid-cols-2 sm:gap-10 xl:grid-cols-3'
  }
}

export function StandaloneShowroom({ slug, preview = false }: { slug: string; preview?: boolean }) {
  const [payload, setPayload] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [catalogueSearch, setCatalogueSearch] = useState('')
  const basket = useBasket()
  useEffect(() => {
    let active = true
    fetch(`/api/showrooms/public/${encodeURIComponent(slug)}${preview ? '?preview=1' : ''}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('not found')
        return response.json() as Promise<Payload>
      })
      .then((data) => { if (active) setPayload(data) })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug])

  const template = useMemo(() => payload ? getShowroomTemplate(payload.showroom.templateId, payload.showroom.templateVersion) : undefined, [payload])
  const productGroups = useMemo(() => {
    if (!payload || !template) return []
    const bindings = payload.categoryGrammars.map((binding) => ({
      categoryKey: binding.categoryKey,
      grammarId: binding.grammarId.toLowerCase() as MerchandisingGrammarId,
      source: binding.source === 'MERCHANT_CONFIRMED' ? 'merchant-confirmed' as const : 'platform-default' as const,
      updatedAt: binding.confirmedAt || undefined,
    }))
    const groups = new Map<string, { category: string; grammar: MerchandisingGrammar; products: Product[] }>()
    for (const product of payload.products) {
      const category = product.category?.trim() || 'Products'
      const key = category.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      let group = groups.get(key)
      if (!group) {
        group = { category, grammar: resolveMerchandisingGrammar({ category, templateVertical: template.vertical, categoryBindings: bindings }), products: [] }
        groups.set(key, group)
      }
      group.products.push(product)
    }
    return [...groups.values()]
  }, [payload, template])
  const hasSearchLedProducts = productGroups.some((group) => group.grammar.discoveryBias === 'search-led')
  const visibleProductGroups = useMemo(() => {
    const query = catalogueSearch.trim().toLowerCase()
    if (!query) return productGroups
    return productGroups.map((group) => ({
      ...group,
      products: group.products.filter((product) => [product.title, product.category, product.brand, product.model, ...product.typedAttributes.flatMap((attribute) => [attribute.key, attribute.label, attribute.textValue ?? '', attribute.numericValue?.toString() ?? '', attribute.unit ?? ''])].join(' ').toLowerCase().includes(query)),
    })).filter((group) => group.products.length > 0)
  }, [catalogueSearch, productGroups])
  if (loading) return <main className="min-h-screen animate-pulse bg-[#f5f0e7] p-6"><div className="mx-auto max-w-6xl"><div className="h-5 w-32 bg-black/10" /><div className="mt-16 h-[42vh] bg-black/10" /><div className="mt-10 h-5 w-1/3 bg-black/10" /></div></main>
  if (error || !payload || !template) return <main className="grid min-h-screen place-items-center bg-[#f5f0e7] px-6 text-center text-[#292820]"><div><p className="text-xs uppercase tracking-[.2em] opacity-80">Mudaala showroom</p><h1 className="mt-4 text-3xl font-semibold">This showroom is unavailable</h1><p className="mt-3 text-sm opacity-85">The shop may have unpublished this page or changed its address.</p><a href="/" className="mt-7 inline-block border-b border-current pb-1 text-sm">Explore Mudaala</a></div></main>

  const { showroom, shop } = payload
  const shopBasketLines = basket.lines[shop.id] ?? {}
  const shopBasketItems = Object.values(shopBasketLines)
  const shopBasketUnits = shopBasketItems.reduce((sum, line) => sum + line.qty, 0)
  const shopBasketSubtotal = basketSubtotal(shopBasketItems)
  const hasAisleProducts = productGroups.some((group) => group.grammar.id === 'aisle')
  const hasAboutSection = Boolean(showroom.story?.trim() || shop.description?.trim())
  const primary = showroom.primaryColor || accents[template.accent] || '#47734d'
  const accent = showroom.accentColor || accents[template.accent] || primary
  const surface = surfaces[template.surface] || surfaces.paper
  const heroPhoto = showroom.coverPhotoUrl || showroom.photos[0] || null
  const galleryPhotos = showroom.coverPhotoUrl ? showroom.photos.slice(0, 3) : showroom.photos.slice(1, 4)
  const heroLayoutClass: Record<string, string> = {
    'cover-story': 'grid gap-8 md:grid-cols-[1.05fr_.95fr] md:items-end',
    'full-bleed': 'grid gap-6',
    'split-editorial': 'grid gap-8 md:grid-cols-[.85fr_1.15fr] md:items-center md:gap-14',
    'product-stage': 'grid gap-8 md:grid-cols-[.7fr_1.3fr] md:items-center md:gap-16',
    'type-led': 'grid gap-8 md:grid-cols-[1fr_.7fr] md:items-end',
    'lookbook': 'grid gap-5',
    'catalogue': 'grid gap-8 md:grid-cols-[1fr_1.1fr] md:items-end',
    'brand-film': 'grid gap-5',
    'campaign': 'grid gap-8 md:grid-cols-[1.2fr_.8fr] md:items-center',
    'manifesto': 'mx-auto grid max-w-4xl gap-8 text-center',
  }
  const titleStyles: Record<string, string> = {
    'atelier-edit': 'font-serif text-5xl font-normal leading-[.9] tracking-[-.055em] sm:text-7xl',
    'the-collection': 'font-serif text-5xl font-normal leading-[.98] sm:text-7xl',
    'object-study': 'text-5xl font-medium leading-[.9] tracking-[-.06em] sm:text-8xl',
    'daily-goods': 'text-4xl font-semibold leading-[1.02] tracking-[-.045em] sm:text-6xl',
    'maison-noir': 'font-serif text-5xl font-normal leading-[.98] tracking-[-.04em] sm:text-7xl',
    'new-wave': 'text-5xl font-black uppercase leading-[.82] tracking-[-.07em] sm:text-8xl',
    'the-brand-story': 'font-serif text-5xl font-normal leading-[1.02] sm:text-7xl',
    'market-day': 'text-5xl font-black uppercase leading-[.84] tracking-[-.065em] sm:text-8xl',
    'skin-notes': 'font-serif text-5xl font-normal leading-[1.04] sm:text-7xl',
    'street-uniform': 'text-5xl font-black uppercase leading-[.82] tracking-[-.07em] sm:text-8xl',
    'tech-index': 'font-mono text-4xl font-semibold leading-[.98] tracking-[-.06em] sm:text-6xl',
    'living-spaces': 'font-serif text-5xl font-normal leading-[.96] tracking-[-.04em] sm:text-7xl',
    'small-treasures': 'font-serif text-5xl font-normal leading-[.98] sm:text-7xl',
    'form-and-function': 'text-5xl font-semibold leading-[.88] tracking-[-.06em] sm:text-7xl',
    'home-rituals': 'font-serif text-5xl font-normal leading-[1.02] sm:text-7xl',
    'the-pantry': 'font-serif text-5xl font-semibold leading-[.94] sm:text-7xl',
    'made-by-hand': 'font-serif text-5xl font-normal italic leading-[1.02] sm:text-7xl',
    'the-footnote': 'font-serif text-5xl font-normal leading-[.9] tracking-[-.05em] sm:text-7xl',
    'the-studio-shop': 'text-5xl font-semibold leading-[.92] tracking-[-.055em] sm:text-7xl',
    'open-shelf': 'text-4xl font-semibold leading-[1.02] tracking-[-.04em] sm:text-6xl',
  }
  const titleClass = titleStyles[template.id] || 'text-4xl font-semibold leading-[.98] tracking-[-.045em] sm:text-6xl'
  const heroImageStyles: Record<string, string> = {
    'atelier-edit': 'aspect-[5/6] md:aspect-[4/5]',
    'the-collection': 'aspect-[16/8]',
    'object-study': 'aspect-[1/1] md:aspect-[5/6]',
    'daily-goods': 'aspect-[5/4]',
    'maison-noir': 'aspect-[4/5]',
    'new-wave': 'aspect-[5/4]',
    'the-brand-story': 'aspect-[16/9]',
    'market-day': 'aspect-[5/4]',
    'skin-notes': 'aspect-[4/5]',
    'street-uniform': 'aspect-[16/9]',
    'tech-index': 'aspect-square',
    'living-spaces': 'aspect-[16/9]',
    'small-treasures': 'aspect-square',
    'form-and-function': 'aspect-[5/4]',
    'home-rituals': 'aspect-[16/10]',
    'the-pantry': 'aspect-[5/4]',
    'made-by-hand': 'aspect-[16/9]',
    'the-footnote': 'aspect-[4/5]',
    'the-studio-shop': 'aspect-[5/4]',
    'open-shelf': 'aspect-[5/4]',
  }
  return (
    <main className={`min-h-screen ${surface} ${hasAisleProducts && shopBasketUnits > 0 ? 'pb-24' : ''}`} style={{ '--showroom-accent': accent } as CSSProperties}>
      <header className={`sticky top-0 z-40 border-b border-current/15 bg-inherit/95 backdrop-blur-md ${templateHeaderClasses[template.id] || ''}`}>
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-10 sm:py-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <a href="/" aria-label="Back to Mudaala marketplace" className="shrink-0 rounded-sm bg-[#f5f0e7] px-2 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
              <Image src="/logo.svg" alt="Mudaala" width={142} height={44} priority className="h-7 w-auto object-contain sm:h-9" />
            </a>
            <span aria-hidden="true" className="h-8 w-px shrink-0 bg-current/20" />
            <a href="#top" className="flex min-w-0 items-center gap-2">
              {showroom.logoUrl || shop.logoUrl ? <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full"><Image src={showroom.logoUrl || shop.logoUrl!} alt="" fill unoptimized sizes="32px" className="object-cover" /></span> : null}
              <span className="min-w-0"><span className="block max-w-[22vw] truncate text-xs font-semibold tracking-tight sm:max-w-none sm:text-sm">{shop.name}</span><span className="mt-0.5 block truncate text-[9px] font-medium uppercase tracking-[.12em] opacity-85">{shop.area || shop.county || shop.category || 'Independent shop'}</span></span>
            </a>
          </div>
          <nav aria-label="Showroom navigation" className="flex shrink-0 items-center gap-3 text-[10px] font-semibold sm:gap-6 sm:text-xs">
            <a href="/" className="hidden rounded-sm border border-current/25 px-3 py-2 transition-colors hover:bg-current/5 sm:inline-flex">Back to Mudaala</a>
            <a href="#collection" className="rounded-sm py-2 underline-offset-4 hover:underline">Products</a>
            {hasAboutSection ? <a href="#about" className="hidden rounded-sm py-2 underline-offset-4 hover:underline sm:inline">About</a> : null}
            <a href="#contact" className="rounded-sm bg-[#0B2E24] px-3 py-2 text-white transition-colors hover:bg-[#174A39] sm:px-4">Contact</a>
          </nav>
        </div>
        <div className="flex items-center justify-center border-t border-current/10 px-4 py-1.5 sm:hidden">
          <a href="/" className="text-[10px] font-semibold underline underline-offset-4">← Back to Mudaala marketplace</a>
          <span className="mx-3 h-3 w-px bg-current/25" />
          <a href={hasAboutSection ? '#about' : '#collection'} className="text-[10px] font-semibold underline underline-offset-4">{hasAboutSection ? 'Discover this shop' : 'View products'}</a>
        </div>
        {hasSearchLedProducts && <div className="mx-auto max-w-[1440px] px-4 pb-3 sm:px-10"><label htmlFor="showroom-catalogue-search" className="sr-only">Search products and specifications</label><input id="showroom-catalogue-search" type="search" value={catalogueSearch} onChange={(event) => setCatalogueSearch(event.target.value)} placeholder="Search products, sizes and specifications" className="min-h-11 w-full border border-current/25 bg-inherit px-4 text-sm outline-none placeholder:opacity-60 focus:border-current" /></div>}
      </header>

      <section id="top" className="scroll-mt-24 mx-auto max-w-[1440px] px-5 pb-14 pt-5 sm:px-10 sm:pb-24 sm:pt-12">
        {template.hero === 'catalogue' ? (
          <div className="grid gap-7 border-y border-current/15 py-8 sm:py-10 md:grid-cols-[.9fr_1.1fr] md:items-center">
            <div>
              <p className="text-[10px] uppercase tracking-[.22em] opacity-85">{template.name}</p>
              <h1 className={`mt-5 max-w-3xl ${titleClass}`}>{showroom.headline || showroom.title}</h1>
              {showroom.introduction ? <p className="mt-5 max-w-xl text-sm leading-7 opacity-85">{showroom.introduction}</p> : null}
            </div>
            <div className="grid min-w-0 gap-4 sm:grid-cols-[1.2fr_.8fr] sm:items-end">
              {heroPhoto ? (
                <div className={`relative overflow-hidden bg-black/5 ${heroImageStyles[template.id] || 'aspect-[5/4]'}`}>
                  <Image src={heroPhoto} alt={`${shop.name} showroom cover`} fill priority unoptimized sizes="(max-width: 768px) 100vw, 55vw" className="object-cover" />
                </div>
              ) : preview ? (
                <div className="grid aspect-[5/4] place-items-center bg-current/[0.06] px-5 text-center text-xs opacity-70">
                  Add a cover photo to complete this design
                </div>
              ) : null}
              <div className="md:justify-self-end md:max-w-sm">
                {!showroom.introduction && shop.description ? <p className="text-sm leading-7 opacity-85">{shop.description}</p> : null}
                <p className="mt-4 text-xs font-medium opacity-85">{payload.products.length} selected {payload.products.length === 1 ? 'product' : 'products'}</p>
                <a href="#collection" className="mt-5 inline-flex items-center gap-2 border-b pb-1.5 text-xs font-semibold" style={{ borderColor: accent }}>
                  Browse products <span aria-hidden="true">↗</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className={`${templateHeroClasses[template.id] || heroLayoutClass[template.hero] || 'grid gap-8'} ${template.id === 'manifesto' ? 'py-8 sm:py-12' : ''} ${template.id === 'tech-index' ? 'border-y border-current/20 py-8' : ''} ${template.id === 'market-day' ? 'items-stretch' : ''}`}>
            <div className={template.hero === 'full-bleed' ? 'order-2' : ''}>
              <p className="text-[10px] uppercase tracking-[.22em] opacity-85">{template.name} <span className="px-2">/</span> {shop.category || 'Shop'}</p>
              <h1 className={`mt-6 max-w-4xl ${titleClass}`}>{showroom.headline || showroom.title}</h1>
              {showroom.introduction && <p className="mt-6 max-w-xl text-sm leading-7 opacity-85 sm:text-base">{showroom.introduction}</p>}
              <a href="#collection" className="mt-8 inline-flex items-center gap-3 border-b pb-2 text-xs font-semibold" style={{ borderColor: accent }}>Explore the collection <span aria-hidden="true">↗</span></a>
            </div>
            {heroPhoto && <div className={`relative overflow-hidden bg-black/5 ${heroImageStyles[template.id] || 'aspect-[5/4]'} ${template.id === 'street-uniform' || template.id === 'new-wave' ? 'ring-1 ring-current/20' : ''}`}><Image src={heroPhoto} alt={showroom.title} fill priority unoptimized sizes="(max-width: 768px) 100vw, 60vw" className="object-cover" /></div>}
          </div>
        )}
        {template.hero === 'full-bleed' && <p className="mt-4 text-[10px] uppercase tracking-[.18em] opacity-85">{shop.name} · {shop.area || shop.county || 'Uganda'}</p>}
      </section>

      {galleryPhotos.length > 0 && <section className="mx-auto grid max-w-[1440px] grid-cols-2 gap-2 px-5 pb-16 sm:grid-cols-3 sm:gap-4 sm:px-10">{galleryPhotos.map((photo, index) => <div key={photo} className={`relative overflow-hidden bg-black/5 ${index === 0 ? 'aspect-[4/5]' : 'aspect-[4/5]'}`}><Image src={photo} alt={`${shop.name} showroom photograph ${index + 2}`} fill unoptimized sizes="33vw" className="object-cover" /></div>)}</section>}

      {showroom.sections.map((section, index) => <section key={index} className="mx-auto grid max-w-[1440px] gap-5 border-t border-current/15 px-5 py-12 sm:grid-cols-[.7fr_1.3fr] sm:px-10 sm:py-16">{section.photoUrl && <div className="relative aspect-[5/4] overflow-hidden"><Image src={section.photoUrl} alt={section.heading || shop.name} fill unoptimized sizes="50vw" className="object-cover" /></div>}<div className="self-center"><p className="text-[10px] uppercase tracking-[.2em] opacity-85">0{index + 1}</p>{section.heading && <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-4xl">{section.heading}</h2>}{section.body && <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-7 opacity-85">{section.body}</p>}</div></section>)}

      <section id="collection" className="scroll-mt-24 mx-auto max-w-[1440px] px-5 py-14 sm:px-10 sm:py-20">
        <div className="mb-8 flex items-end justify-between gap-4 border-b border-current/20 pb-5 sm:mb-12">
          <div><p className="text-[10px] uppercase tracking-[.2em] opacity-85">From this shop</p><h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">{showroom.title}</h2></div>
          <p className="text-right text-[10px] uppercase tracking-[.14em] opacity-85">{visibleProductGroups.reduce((count, group) => count + group.products.length, 0)} items</p>
        </div>
        {visibleProductGroups.length ? <div className="space-y-14 sm:space-y-20">{visibleProductGroups.map((group) => <section key={group.category} aria-label={`${group.category} products`}><div className="mb-5 flex items-end justify-between gap-4 border-b border-current/15 pb-3"><div><p className="text-[9px] uppercase tracking-[.18em] opacity-65">{group.grammar.vertical}</p><h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{group.category}</h3></div><p className="text-[10px] tabular-nums opacity-65">{group.products.length} items</p></div><div className={grammarGridClass(group.grammar)}>{group.products.map((product) => <ProductCard key={product.id} product={product} grammar={group.grammar} accent={accent} templateId={template.id} shop={shop} basketQty={shopBasketLines[product.id]?.qty ?? 0} showroomSlug={showroom.slug} />)}</div></section>)}</div> : <p className="py-16 text-center text-sm opacity-80">{catalogueSearch.trim() ? 'No products match this search.' : 'The shop is preparing its collection. Check back for products you can enquire about directly on Mudaala.'}</p>}
      </section>

      {hasAboutSection && <section id="about" className="scroll-mt-24 border-y border-current/15 px-5 py-16 sm:px-10 sm:py-24"><div className="mx-auto max-w-3xl"><p className="text-[10px] uppercase tracking-[.2em] opacity-85">A little about us</p><h2 className="mt-4 text-3xl font-semibold tracking-tight sm:text-5xl">{shop.name}</h2><p className="mt-6 whitespace-pre-line text-sm leading-8 opacity-85 sm:text-base">{showroom.story || shop.description}</p></div></section>}

      {hasAisleProducts && shopBasketUnits > 0 && <div className="fixed inset-x-0 bottom-0 z-50 border-t border-current/20 bg-[#0B2E24] px-4 py-3 text-[#F6F1E4]"><a href="/#/basket" className="mx-auto flex max-w-6xl items-center justify-between gap-4"><span><span className="block text-xs font-semibold">Basket · {shopBasketUnits} {shopBasketUnits === 1 ? 'item' : 'items'}</span><span className="mt-0.5 block text-[10px] opacity-75">This shop · seller confirms availability and total</span></span><span className="text-right"><span className="block text-sm font-semibold tabular-nums">{shopBasketSubtotal ? formatUgx(Math.round(shopBasketSubtotal.amount)) : 'View basket'}</span><span className="text-[9px] uppercase tracking-[.12em]">Open basket →</span></span></a></div>}

      <footer id="contact" className="scroll-mt-24 mx-auto max-w-[1440px] px-5 py-12 sm:px-10 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-2 sm:items-end">
          <div><p className="text-[10px] uppercase tracking-[.2em] opacity-85">Continue on Mudaala</p><h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{shop.name}</h2><p className="mt-3 text-sm opacity-80">{[shop.area, shop.county].filter(Boolean).join(', ')}</p>{shop.hours && <p className="mt-2 text-xs opacity-85">{shop.hours}</p>}{shop.shopCode && <p className="mt-4 text-[10px] uppercase tracking-[.18em] opacity-85">Mudaala shop code · {shop.shopCode}</p>}</div>
          <div className="flex flex-wrap gap-3 sm:justify-end">{shop.websiteUrl && <a href={shop.websiteUrl} target="_blank" rel="noreferrer" className="border border-current/30 px-5 py-3 text-xs font-semibold">Website ↗</a>}<a href="#collection" className="px-5 py-3 text-xs font-semibold" style={{ backgroundColor: primary, color: '#fff' }}>Choose a product to contact the seller</a></div>
        </div>
        <div className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-current/15 pt-5 text-[10px] opacity-85"><span>{shop.name} · {template.name}</span><span>Independent shop on Mudaala</span></div>
      </footer>
    </main>
  )
}
