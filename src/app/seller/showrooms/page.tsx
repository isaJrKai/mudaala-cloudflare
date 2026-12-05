'use client'

import Image from 'next/image'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { apiFetch } from '@/lib/client'
import { SHOWROOM_TEMPLATES, type ShowroomTemplate } from '@/lib/showroom/templates'
import { grammarForCategory, grammarForTemplateVertical, type MerchandisingGrammarId } from '@/lib/showroom/merchandising-grammar'

type Product = { id: string; title: string; category: string; price: number | null; currency: string; photos: string[] }
type Existing = { id: string; slug: string; title: string; templateId: string; status: string; updatedAt: string; headline?: string | null; introduction?: string | null; story?: string | null; logoUrl?: string | null; primaryColor?: string | null; accentColor?: string | null; coverPhotoUrl?: string | null; photos?: string[]; sections?: Array<{ heading?: string; body?: string }>; listingIds?: string[] }
type Upload = { url: string }
type ApiResponse = { showrooms: Existing[] }
type ProductResponse = { products: Product[] }
type GrammarResponse = { bindings: { categoryKey: string; grammarId: string; source: string }[]; proposals?: { categoryKey: string; grammarId: MerchandisingGrammarId | null; confidence: number; blocked: boolean; reasons: string[]; skuCount: number }[] }
const GRAMMAR_OPTIONS: { id: MerchandisingGrammarId; name: string; description: string }[] = [
  { id: 'editorial', name: 'Editorial', description: 'Portrait looks, size availability and collection-led browsing.' },
  { id: 'aisle', name: 'Aisle', description: 'Compact product packs, unit prices, quick adds and a shop basket.' },
  { id: 'specification', name: 'Specification', description: 'Technical product rows, structured attributes and quantity price tiers.' },
  { id: 'room', name: 'Room', description: 'Landscape room scenes, dimensions and considered product discovery.' },
]
function categoryGrammarKey(value: string) { return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }

const surface: Record<string, string> = {
  paper: 'bg-[#f2ece1]', chalk: 'bg-[#f7f7f3]', sand: 'bg-[#e8dece]',
  ink: 'bg-[#1c1d19] text-white', clay: 'bg-[#eee0d5]', stone: 'bg-[#e5e4dd]',
}
const accent: Record<string, string> = {
  leaf: '#47734d', mango: '#dfa02c', copper: '#a66c4c',
  cobalt: '#345d9b', terracotta: '#b76d51', mono: '#77766f',
}

const previewLayouts: Record<string, string[]> = {
  'atelier-edit': ['col-span-4 row-span-3', 'col-span-2 row-span-2', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'the-collection': ['col-span-3 row-span-3', 'col-span-3 row-span-2', 'col-span-3 row-span-1', 'col-span-3 row-span-1'],
  'object-study': ['col-span-6 row-span-3', 'col-span-2 row-span-1', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'daily-goods': ['col-span-2 row-span-2', 'col-span-2 row-span-2', 'col-span-2 row-span-2', 'col-span-3 row-span-1'],
  'maison-noir': ['col-span-3 row-span-3', 'col-span-3 row-span-3', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'new-wave': ['col-span-4 row-span-2', 'col-span-2 row-span-3', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'the-brand-story': ['col-span-2 row-span-3', 'col-span-4 row-span-2', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'market-day': ['col-span-2 row-span-2', 'col-span-2 row-span-3', 'col-span-2 row-span-1', 'col-span-2 row-span-2'],
  'skin-notes': ['col-span-3 row-span-3 rounded-t-full', 'col-span-3 row-span-2 rounded-t-full', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'street-uniform': ['col-span-6 row-span-2', 'col-span-3 row-span-2', 'col-span-3 row-span-2', 'col-span-2 row-span-1'],
  'tech-index': ['col-span-2 row-span-3', 'col-span-4 row-span-1', 'col-span-4 row-span-1', 'col-span-4 row-span-1'],
  'living-spaces': ['col-span-6 row-span-2', 'col-span-3 row-span-2', 'col-span-3 row-span-2', 'col-span-2 row-span-1'],
  'small-treasures': ['col-span-3 row-span-3 rounded-full', 'col-span-3 row-span-3 rounded-full', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'form-and-function': ['col-span-4 row-span-2', 'col-span-2 row-span-3', 'col-span-2 row-span-2', 'col-span-2 row-span-1'],
  'home-rituals': ['col-span-3 row-span-3', 'col-span-3 row-span-3', 'col-span-3 row-span-1', 'col-span-3 row-span-1'],
  'the-pantry': ['col-span-3 row-span-2', 'col-span-3 row-span-2', 'col-span-2 row-span-2', 'col-span-2 row-span-2'],
  'made-by-hand': ['col-span-2 row-span-3', 'col-span-4 row-span-2', 'col-span-2 row-span-1', 'col-span-2 row-span-1'],
  'the-footnote': ['col-span-2 row-span-3', 'col-span-2 row-span-2', 'col-span-2 row-span-3', 'col-span-2 row-span-1'],
  'the-studio-shop': ['col-span-3 row-span-2', 'col-span-3 row-span-1', 'col-span-2 row-span-2', 'col-span-2 row-span-2'],
  'open-shelf': ['col-span-2 row-span-2', 'col-span-2 row-span-2', 'col-span-2 row-span-2', 'col-span-3 row-span-1'],
}

function TemplateCard({ template, selected, onSelect, previewImages }: { template: ShowroomTemplate; selected: boolean; onSelect: () => void; previewImages: string[] }) {
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={`group overflow-hidden rounded-2xl border text-left transition-all ${selected ? 'border-[#47734d] ring-2 ring-[#47734d]/20' : 'border-black/10 hover:border-black/30'}`}>
      <div className={`relative flex aspect-[1.35/1] flex-col justify-between overflow-hidden p-4 sm:p-5 ${surface[template.surface] || 'bg-stone-100'}`}>
        <div className="flex items-center justify-between gap-2"><span className="text-[8px] uppercase tracking-[.2em] opacity-60">{template.name}</span><span className="h-2 w-2 rounded-full" style={{ backgroundColor: accent[template.accent] }} /></div>
        <div className={`max-w-[90%] ${template.hero === 'type-led' || template.hero === 'manifesto' ? 'font-serif text-2xl leading-[.95]' : template.hero === 'campaign' ? 'text-2xl font-black uppercase leading-[.85]' : 'text-xl font-semibold leading-[.95]'}`}>{template.name}</div>
        <div className="grid h-16 grid-cols-6 grid-rows-3 gap-1.5">
          {(previewLayouts[template.id] || previewLayouts['open-shelf']).map((tile, index) => (
            <span key={index} className={`relative block min-h-0 overflow-hidden bg-current/10 ${tile}`}>
              {previewImages[index] ? <Image src={previewImages[index]} alt="" fill unoptimized sizes="(max-width: 640px) 30vw, 15vw" className="object-cover" /> : null}
            </span>
          ))}
        </div>
        {selected && <span className="absolute right-3 top-3 rounded-full bg-[#47734d] px-2.5 py-1 text-[9px] font-semibold text-white">Selected</span>}
      </div>
      <div className="bg-white px-4 py-3 sm:px-5">
        <p className="text-xs font-semibold">{template.name}</p>
        <p className="mt-1 text-[11px] leading-5 text-neutral-600">{template.promise}</p>
        <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-neutral-500">{template.artDirection}</p>
        <p className="mt-2 text-[9px] uppercase tracking-[.14em] text-neutral-400">{template.bestFor}</p>
      </div>
    </button>
  )
}

function GrammarMiniPreview({ title, grammarId, products }: {
  title: string
  grammarId: MerchandisingGrammarId
  products: Product[]
}) {
  const sample = products.slice(0, 3)
  const imageRatio = grammarId === 'editorial' ? 'aspect-[4/5]' : grammarId === 'room' ? 'aspect-[3/2]' : 'aspect-square'
  const layout = grammarId === 'editorial' ? 'grid grid-cols-2 gap-2' : grammarId === 'aisle' ? 'grid grid-cols-3 gap-1.5' : grammarId === 'room' ? 'grid grid-cols-1 gap-2' : 'space-y-2'
  return (
    <div className="min-w-0 rounded-xl border border-black/10 bg-[#faf9f6] p-3">
      <p className="mb-3 text-[10px] font-semibold uppercase tracking-[.12em] text-neutral-500">{title}</p>
      <div className={layout}>
        {sample.map((product) => grammarId === 'specification' ? (
          <div key={product.id} className="flex min-w-0 items-center gap-2 border-b border-black/10 pb-2 last:border-0">
            <div className="relative size-10 shrink-0 overflow-hidden bg-black/5">{product.photos[0] ? <Image src={product.photos[0]} alt="" fill unoptimized sizes="40px" className="object-cover" /> : null}</div>
            <div className="min-w-0"><p className="truncate text-[10px] font-medium">{product.title}</p><p className="mt-0.5 text-[9px] text-neutral-500">{product.category} · {product.price === null ? 'Ask seller' : new Intl.NumberFormat('en-UG').format(product.price) + ' ' + product.currency}</p></div>
          </div>
        ) : (
          <div key={product.id} className="min-w-0">
            <div className={'relative overflow-hidden bg-black/5 ' + imageRatio}>{product.photos[0] ? <Image src={product.photos[0]} alt="" fill unoptimized sizes={grammarId === 'aisle' ? '28vw' : '42vw'} className="object-cover" /> : null}</div>
            <p className={'mt-1 truncate text-[9px] ' + (grammarId === 'editorial' ? 'font-medium' : 'font-normal')}>{product.title}</p>
            {grammarId !== 'aisle' && <p className="text-[8px] text-neutral-500">{product.price === null ? 'Ask seller' : new Intl.NumberFormat('en-UG').format(product.price) + ' ' + product.currency}</p>}
          </div>
        ))}
      </div>
      {!sample.length && <p className="text-[10px] text-neutral-400">No linked products in this category yet.</p>}
    </div>
  )
}

export default function SellerShowroomsPage() {
  const router = useRouter()
  const [selected, setSelected] = useState(SHOWROOM_TEMPLATES[0].id)
  const [title, setTitle] = useState('')
  const [headline, setHeadline] = useState('')
  const [introduction, setIntroduction] = useState('')
  const [story, setStory] = useState('')
  const [sectionHeading, setSectionHeading] = useState('')
  const [sectionBody, setSectionBody] = useState('')
  const [coverPhotoUrl, setCoverPhotoUrl] = useState('')
  const [logoUrl, setLogoUrl] = useState('')
  const [primaryColor, setPrimaryColor] = useState('#47734d')
  const [accentColor, setAccentColor] = useState('#dfa02c')
  const [photos, setPhotos] = useState<string[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [listingIds, setListingIds] = useState<string[]>([])
  const [showrooms, setShowrooms] = useState<Existing[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingStatus, setEditingStatus] = useState('DRAFT')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [grammarBindings, setGrammarBindings] = useState<Record<string, MerchandisingGrammarId>>({})
  const [grammarProposals, setGrammarProposals] = useState<NonNullable<GrammarResponse['proposals']>>([])
  const [grammarSelections, setGrammarSelections] = useState<Record<string, MerchandisingGrammarId>>({})
  const [grammarSaving, setGrammarSaving] = useState<string | null>(null)
  const [grammarError, setGrammarError] = useState('')
  const [grammarSaved, setGrammarSaved] = useState<string | null>(null)
  const chosen = useMemo(() => SHOWROOM_TEMPLATES.find((item) => item.id === selected) || SHOWROOM_TEMPLATES[0], [selected])
  const visibleTemplates = useMemo(() => SHOWROOM_TEMPLATES.filter((item) => `${item.name} ${item.bestFor} ${item.vertical}`.toLowerCase().includes(search.trim().toLowerCase())), [search])
  const productCategories = useMemo(() => [...new Set(products.map((product) => product.category?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b)), [products])
  const templatePreviewImages = useMemo(
    () => [...new Set([coverPhotoUrl, ...photos, ...products.flatMap((product) => product.photos)].filter((url): url is string => Boolean(url)))].slice(0, 4),
    [coverPhotoUrl, photos, products],
  )

  useEffect(() => {
    let active = true
    Promise.all([
      apiFetch<ApiResponse>('/api/showrooms'),
      apiFetch<ProductResponse>('/api/showrooms/products'),
      apiFetch<GrammarResponse>('/api/my/showroom-grammars').catch(() => ({ bindings: [], proposals: [] })),
    ]).then(([showroomData, productData, grammarData]) => {
      if (!active) return
      setShowrooms(showroomData.showrooms)
      setProducts(productData.products)
      const savedBindings = Object.fromEntries(grammarData.bindings.map((binding) => [binding.categoryKey, binding.grammarId.toLowerCase() as MerchandisingGrammarId]))
      setGrammarBindings(savedBindings)
      setGrammarSelections(savedBindings)
      setGrammarProposals(grammarData.proposals || [])
      const editId = new URLSearchParams(window.location.search).get('edit')
      const existing = showroomData.showrooms.find((item) => item.id === editId)
      if (existing) {
        setEditingId(existing.id)
        setEditingStatus(existing.status)
        setSelected(existing.templateId)
        setTitle(existing.title)
        setHeadline(existing.headline || '')
        setIntroduction(existing.introduction || '')
        setStory(existing.story || '')
        setLogoUrl(existing.logoUrl || '')
        setPrimaryColor(existing.primaryColor || '#47734d')
        setAccentColor(existing.accentColor || '#dfa02c')
        setCoverPhotoUrl(existing.coverPhotoUrl || '')
        setPhotos(existing.photos || [])
        setListingIds(existing.listingIds || [])
        setSectionHeading(existing.sections?.[0]?.heading || '')
        setSectionBody(existing.sections?.[0]?.body || '')
      }
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : 'Could not load your shop data. Sign in and try again.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  function chooseCover(photo: string) {
    if (photo === coverPhotoUrl) return
    setPhotos((current) => [coverPhotoUrl, ...current.filter((item) => item !== photo)].filter(Boolean).slice(0, 15))
    setCoverPhotoUrl(photo)
  }

  function movePhoto(index: number, direction: -1 | 1) {
    setPhotos((current) => {
      const next = [...current]
      const target = index + direction
      if (target < 0 || target >= next.length) return current
      const selectedPhoto = next[index]
      next[index] = next[target]
      next[target] = selectedPhoto
      return next
    })
  }

  function removePhoto(photo: string) {
    setPhotos((current) => current.filter((item) => item !== photo))
  }

  async function uploadPhoto(file?: File) {
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file, file.name)
      const result = await apiFetch<Upload>('/api/upload/local', { method: 'POST', body: form })
      if (!coverPhotoUrl) setCoverPhotoUrl(result.url)
      else setPhotos((current) => [...current, result.url].slice(0, 15))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  async function uploadLogo(file?: File) {
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file, file.name)
      const result = await apiFetch<Upload>('/api/upload/local', { method: 'POST', body: form })
      setLogoUrl(result.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Logo upload failed. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  async function create(status: 'DRAFT' | 'PUBLISHED') {
    setBusy(true)
    setError('')
    try {
      const nextStatus = editingId && editingStatus === 'PUBLISHED' ? 'PUBLISHED' : status
      const payload = {
        templateId: selected,
        title: title.trim() || chosen.name,
        headline: headline.trim() || null,
        introduction: introduction.trim() || null,
        story: story.trim() || null,
        sections: sectionHeading.trim() || sectionBody.trim() ? [{ heading: sectionHeading.trim() || undefined, body: sectionBody.trim() || undefined }] : [],
        coverPhotoUrl: coverPhotoUrl || null,
        logoUrl: logoUrl || null,
        primaryColor,
        accentColor,
        photos,
        listingIds,
        status: nextStatus,
      }
      const result = editingId
        ? await apiFetch<{ showroom: Existing }>('/api/showrooms/' + encodeURIComponent(editingId), { method: 'PATCH', body: JSON.stringify(payload) })
        : await apiFetch<{ showroom: Existing }>('/api/showrooms', { method: 'POST', body: JSON.stringify(payload) })
      if (nextStatus === 'PUBLISHED') router.push(`/showroom/${result.showroom.slug}`)
      else router.push(`/seller/showrooms/${result.showroom.slug}/preview`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your showroom could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmCategoryGrammar(category: string) {
    const key = categoryGrammarKey(category)
    const grammarId = grammarSelections[key] || grammarForCategory(category) || grammarForTemplateVertical(chosen.vertical) || 'editorial'
    setGrammarSaving(key)
    setGrammarError('')
    setGrammarSaved(null)
    try {
      await apiFetch('/api/my/showroom-grammars', { method: 'POST', body: JSON.stringify({ categoryKey: key, grammarId: grammarId.toUpperCase() }) })
      setGrammarBindings((current) => ({ ...current, [key]: grammarId }))
      setGrammarSelections((current) => ({ ...current, [key]: grammarId }))
      setGrammarSaved(key)
    } catch (err) {
      setGrammarError(err instanceof Error ? err.message : 'Could not save this category layout. Please try again.')
    } finally {
      setGrammarSaving(null)
    }
  }

  function toggleProduct(id: string) {
    setListingIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
  }

  return (
    <main className="min-h-screen bg-[#f5f3ed] text-[#24251f]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex items-center justify-between gap-4">
          <a href="/" className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#47734d]">Mudaala <span className="px-1 text-neutral-400">/</span> Your shop</a>
          <div className="flex items-center gap-2"><a href="/#/business" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-black/15 bg-white px-4 text-xs font-semibold text-[#34362f] transition hover:border-[#47734d] hover:text-[#47734d]" aria-label="Back to seller dashboard"><span aria-hidden="true">←</span> Back to dashboard</a></div>
        </div>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-[10px] uppercase tracking-[.2em] text-neutral-500">Your shop, presented your way</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">{editingId ? 'Edit your showroom' : 'Create your showroom'}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-neutral-600">Choose a design, add the photos and words you want customers to see, then publish a shop website you can share anywhere.</p></div>
        </div>

        {showrooms.length > 0 && <section className="mt-9 rounded-2xl border border-black/10 bg-white p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Your showrooms</h2><span className="text-xs text-neutral-400">{showrooms.length}</span></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{showrooms.map((item) => { const destination = item.status === 'PUBLISHED' ? '/showroom/' + item.slug : '/seller/showrooms/' + item.slug + '/preview'; return <article key={item.id} className="group flex items-stretch overflow-hidden rounded-xl border border-black/10 transition hover:border-[#47734d]/50 hover:bg-[#faf9f6]"><a href={destination} target={item.status === 'PUBLISHED' ? '_blank' : undefined} rel={item.status === 'PUBLISHED' ? 'noreferrer' : undefined} aria-label={`Open ${item.title} showroom`} className="flex min-w-0 flex-1 items-center justify-between gap-3 p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#47734d]"><div className="min-w-0"><p className="truncate text-sm font-medium">{item.title}</p><p className="mt-1 text-[10px] uppercase tracking-wider text-neutral-400">{item.status}</p></div><span aria-hidden="true" className="shrink-0 text-sm text-[#47734d] transition-transform group-hover:translate-x-0.5">↗</span></a><div className="flex shrink-0 items-center border-l border-black/10 px-3"><a className="text-xs font-semibold text-[#47734d] hover:underline" href={'/seller/showrooms?edit=' + item.id}>Edit</a></div></article> })}</div></section>}

        <section className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 1</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Choose a design</h2><p className="mt-1 text-xs text-neutral-500" aria-live="polite">Showing {visibleTemplates.length} of {SHOWROOM_TEMPLATES.length} designs</p></div>
            <input aria-label="Find a showroom design" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a design or shop type" className="w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d] sm:w-72" />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {visibleTemplates.length ? visibleTemplates.map((template) => <TemplateCard key={template.id} template={template} selected={selected === template.id} onSelect={() => setSelected(template.id)} previewImages={templatePreviewImages} />) : (
              <div role="status" className="col-span-full rounded-2xl border border-dashed border-black/15 bg-white px-5 py-8 text-center">
                <p className="text-sm font-medium">No designs match “{search.trim()}”.</p>
                <button type="button" onClick={() => setSearch('')} className="mt-3 text-xs font-semibold text-[#47734d] underline underline-offset-4">Clear search</button>
              </div>
            )}
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
          <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Merchandising</p>
          <h2 className="mt-1 text-2xl font-semibold">How each category is arranged</h2>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-neutral-500">Mudaala suggests a shopping layout from the category. Choose and confirm it for each category. A saved choice is not silently replaced by future recommendations.</p>
          {productCategories.length ? <div className="mt-5 divide-y divide-black/10">
            {productCategories.map((category) => {
              const key = categoryGrammarKey(category)
              const proposal = grammarProposals.find((item) => item.categoryKey === key)
              const suggested = proposal?.grammarId || grammarForCategory(category) || grammarForTemplateVertical(chosen.vertical) || 'editorial'
              const hasCatalogueProposal = Boolean(proposal?.grammarId)
              const selectedGrammar = grammarSelections[key] || grammarBindings[key] || suggested
              const isConfirmed = Boolean(grammarBindings[key])
              const categoryProducts = products.filter((product) => categoryGrammarKey(product.category) === key).slice(0, 3)
              const alternative = selectedGrammar === suggested
                ? GRAMMAR_OPTIONS.find((option) => option.id !== selectedGrammar)?.id || 'aisle'
                : suggested
              const alternativeLabel = selectedGrammar === suggested ? 'Alternative layout' : 'Category suggestion'
              return <div key={key} className="py-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto] sm:items-center">
                  <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{category}</p><span className="rounded-full bg-[#f1f0eb] px-2 py-1 text-[9px] uppercase tracking-[.1em] text-neutral-500">{isConfirmed ? 'Merchant confirmed' : hasCatalogueProposal ? `Catalogue proposal · ${proposal?.confidence}%` : 'Choose a layout'}</span></div><p className="mt-1 text-[11px] leading-5 text-neutral-500">{GRAMMAR_OPTIONS.find((option) => option.id === selectedGrammar)?.description}{proposal?.reasons?.length ? <span className="mt-1 block text-[10px] opacity-75">{proposal.reasons.join(' ')}</span> : !hasCatalogueProposal ? <span className="mt-1 block text-[10px] opacity-75">Not enough typed catalogue evidence for an automatic proposal. Select the layout that matches how buyers shop.</span> : null}</p></div>
                  <label className="block"><span className="sr-only">Merchandising layout for {category}</span><select value={selectedGrammar} onChange={(event) => setGrammarSelections((current) => ({ ...current, [key]: event.target.value as MerchandisingGrammarId }))} className="min-h-11 w-full rounded-xl border border-black/15 bg-[#faf9f6] px-3 text-xs outline-none focus:border-[#47734d]">{GRAMMAR_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
                  <button type="button" disabled={grammarSaving === key || (isConfirmed && grammarBindings[key] === selectedGrammar)} onClick={() => void confirmCategoryGrammar(category)} className="min-h-11 rounded-full border border-black/20 px-4 text-xs font-semibold disabled:opacity-40">{grammarSaving === key ? 'Saving…' : grammarSaved === key ? 'Saved' : isConfirmed && grammarBindings[key] === selectedGrammar ? 'Confirmed' : 'Confirm layout'}</button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <GrammarMiniPreview title={'Selected · ' + (GRAMMAR_OPTIONS.find((option) => option.id === selectedGrammar)?.name || selectedGrammar)} grammarId={selectedGrammar} products={categoryProducts} />
                  <GrammarMiniPreview title={alternativeLabel + ' · ' + (GRAMMAR_OPTIONS.find((option) => option.id === alternative)?.name || alternative)} grammarId={alternative} products={categoryProducts} />
                </div>
              </div>
            })}
          </div> : <p className="mt-5 rounded-xl bg-[#faf9f6] p-4 text-xs text-neutral-500">Link products with categories to receive merchandising recommendations.</p>}
          {grammarError && <p role="alert" className="mt-3 text-xs text-red-700">{grammarError}</p>}
        </section>

        <section className="mt-12 grid gap-8 lg:grid-cols-[.9fr_1.1fr]">
          <div className="min-w-0 rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
            <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 2</p><h2 className="mt-1 text-2xl font-semibold">Your shop story</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Your shop name and shop code come from your Mudaala profile. Add only the words you want customers to see.</p>
            <label className="mt-6 block text-xs font-medium">Showroom title</label><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. The new season collection" maxLength={100} className="mt-2 w-full rounded-xl border border-black/10 bg-[#faf9f6] px-4 py-3 text-sm outline-none focus:border-[#47734d]" />
            <details className="mt-5 rounded-xl border border-black/10 bg-[#faf9f6]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold">Add more shop details <span className="text-[10px] font-normal text-neutral-400">Optional</span></summary>
              <div className="border-t border-black/10 p-4">
                <label className="block text-xs font-medium">Main heading <span className="font-normal text-neutral-400">(optional)</span></label><input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="A line customers should remember" maxLength={140} className="mt-2 w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d]" />
                <label className="mt-4 block text-xs font-medium">Welcome message <span className="font-normal text-neutral-400">(optional)</span></label><textarea value={introduction} onChange={(event) => setIntroduction(event.target.value)} placeholder="What should people know when they arrive?" maxLength={1000} rows={3} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d]" />
                <label className="mt-4 block text-xs font-medium">About your shop <span className="font-normal text-neutral-400">(optional)</span></label><textarea value={story} onChange={(event) => setStory(event.target.value)} placeholder="Your story, what you make or what makes your shop different" maxLength={5000} rows={4} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d]" />
                <div className="mt-5 border-t border-black/10 pt-4"><p className="text-xs font-semibold">Featured section <span className="font-normal text-neutral-400">(optional)</span></p><label className="mt-3 block text-xs font-medium">Section heading</label><input value={sectionHeading} onChange={(event) => setSectionHeading(event.target.value)} placeholder="e.g. Made for everyday living" maxLength={100} className="mt-2 w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d]" /><label className="mt-3 block text-xs font-medium">Section text</label><textarea value={sectionBody} onChange={(event) => setSectionBody(event.target.value)} placeholder="A little more about this collection, product or offer" maxLength={1200} rows={3} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#47734d]" /></div>
              </div>
            </details>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
              <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 3</p><h2 className="mt-1 text-2xl font-semibold">Choose your photos</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Only photos you upload here are used in the showroom. Mudaala will not pick photos from your existing product listings.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr]">
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-black/20 bg-[#faf9f6] p-4 text-xs hover:border-[#47734d]">{logoUrl ? <span className="relative h-10 w-10 overflow-hidden rounded-full"><Image src={logoUrl} alt="Shop logo" fill unoptimized sizes="40px" className="object-cover" /></span> : <span className="grid h-10 w-10 place-items-center rounded-full bg-black/5 text-lg">＋</span>}<span>{uploading ? 'Uploading…' : 'Add your shop logo'}<span className="mt-1 block text-[10px] text-neutral-400">Optional</span></span><input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
                <div className="rounded-xl border border-black/10 bg-[#faf9f6] p-4"><p className="text-xs font-medium">Your brand colours</p><div className="mt-3 flex gap-4"><label className="flex items-center gap-2 text-[10px] text-neutral-500">Main<input type="color" value={primaryColor} onChange={(event) => setPrimaryColor(event.target.value)} className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent" /></label><label className="flex items-center gap-2 text-[10px] text-neutral-500">Accent<input type="color" value={accentColor} onChange={(event) => setAccentColor(event.target.value)} className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent" /></label></div></div>
              </div>
              <label className="mt-4 flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-black/20 bg-[#faf9f6] px-4 py-6 text-sm hover:border-[#47734d]">{uploading ? 'Uploading photo…' : '＋ Add a showroom photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadPhoto(event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
              {(coverPhotoUrl || photos.length > 0) && <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {coverPhotoUrl && <div className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-lg"><Image src={coverPhotoUrl} alt="Selected showroom cover" fill unoptimized sizes="120px" className="object-cover" /><span className="absolute bottom-1 left-1 rounded bg-black/65 px-2 py-1 text-[9px] text-white">Cover image</span></div><button type="button" onClick={() => { const next = photos[0] || ''; setPhotos((current) => current.slice(1)); setCoverPhotoUrl(next) }} className="mt-2 text-[10px] font-medium text-red-700">Remove cover</button></div>}
                {photos.map((photo, index) => <div key={photo} className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-lg"><Image src={photo} alt={`Showroom photo ${index + 2}`} fill unoptimized sizes="120px" className="object-cover" /></div><div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]"><button type="button" onClick={() => chooseCover(photo)} className="font-semibold text-[#47734d]">Use as cover</button><button type="button" disabled={index === 0} onClick={() => movePhoto(index, -1)} className="disabled:opacity-30">Move left</button><button type="button" disabled={index === photos.length - 1} onClick={() => movePhoto(index, 1)} className="disabled:opacity-30">Move right</button><button type="button" onClick={() => removePhoto(photo)} className="text-red-700">Remove</button></div></div>)}
              </div>}
              <p className="mt-3 text-[10px] text-neutral-400">JPEG, PNG or WebP · up to 8 MB each</p>
            </div>

            <div className="rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
              <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 4</p><h2 className="mt-1 text-2xl font-semibold">Link your products</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Choose which existing Mudaala products belong in this showroom. Nothing is added automatically.</p>
              <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">{products.length ? products.map((product) => <label key={product.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/10 p-3"><input type="checkbox" checked={listingIds.includes(product.id)} onChange={() => toggleProduct(product.id)} className="h-4 w-4 accent-[#47734d]" />{product.photos[0] && <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg"><Image src={product.photos[0]} alt="" fill unoptimized sizes="44px" className="object-cover" /></span>}<span className="min-w-0"><span className="block truncate text-xs font-medium">{product.title}</span><span className="mt-1 block text-[10px] text-neutral-400">{product.category} · {product.price === null ? 'Ask seller' : `${new Intl.NumberFormat('en-UG').format(product.price)} ${product.currency}`}</span></span></label>) : <p className="rounded-xl bg-[#faf9f6] p-4 text-xs text-neutral-500">No active products yet. You can still save your showroom and link products later.</p>}</div>
              <p className="mt-3 text-[10px] text-neutral-400">{listingIds.length} selected · Customers open each product's existing Mudaala listing.</p>
            </div>
          </div>
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
          <div className="min-w-0"><p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Selected design</p><p className="mt-1 text-sm font-semibold">{chosen.name}</p><p className="mt-1 text-xs text-neutral-500">{chosen.promise}</p></div>
          <div className="flex flex-wrap gap-3"><button type="button" disabled={busy || loading} onClick={() => void create('DRAFT')} className="rounded-full border border-black/15 px-5 py-3 text-xs font-semibold disabled:opacity-40">{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save draft'}</button><button type="button" disabled={busy || uploading || loading || (!coverPhotoUrl && photos.length === 0)} onClick={() => void create('PUBLISHED')} className="rounded-full bg-[#47734d] px-6 py-3 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Publishing…' : editingId ? 'Save and publish' : 'Publish showroom'}</button></div>
          {!coverPhotoUrl && photos.length === 0 ? <p role="status" className="mt-3 text-xs text-neutral-500">Add at least one showroom photo to publish. You can save a draft now and finish it later.</p> : null}
        </div>
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {loading && <p className="mt-4 text-xs text-neutral-500">Loading your shop and active products…</p>}
      </div>
    </main>
  )
}
