'use client'

import Image from 'next/image'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { apiFetch } from '@/lib/client'
import { SHOWROOM_TEMPLATES, type ShowroomTemplate } from '@/lib/showroom/templates'

type Product = { id: string; title: string; category: string; price: number | null; currency: string; photos: string[] }
type Existing = { id: string; slug: string; title: string; templateId: string; status: string; updatedAt: string; headline?: string | null; introduction?: string | null; story?: string | null; logoUrl?: string | null; primaryColor?: string | null; accentColor?: string | null; coverPhotoUrl?: string | null; photos?: string[]; sections?: Array<{ heading?: string; body?: string; photoUrl?: string | null }>; listingIds?: string[] }
type SectionDraft = { key: string; heading: string; body: string; photoUrl: string | null }
type Upload = { url: string }
type ApiResponse = { showrooms: Existing[] }
type ProductResponse = { products: Product[] }

const surface: Record<string, string> = {
  paper: 'bg-[#f2ece1]', chalk: 'bg-[#f7f7f3]', sand: 'bg-[#e8dece]',
  ink: 'bg-[#1c1d19] text-white', clay: 'bg-[#eee0d5]', stone: 'bg-[#e5e4dd]',
}
const accent: Record<string, string> = {
  leaf: '#0B2E24', mango: '#E9B824', copper: '#a66c4c',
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
    <button type="button" onClick={onSelect} aria-pressed={selected} className={`group overflow-hidden rounded-2xl border text-left transition-all ${selected ? 'border-[#0B2E24] ring-2 ring-[#0B2E24]/20' : 'border-black/10 hover:border-black/30'}`}>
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
        {selected && <span className="absolute right-3 top-3 rounded-full bg-[#0B2E24] px-2.5 py-1 text-[9px] font-semibold text-white">Selected</span>}
      </div>
      <div className="bg-[#FFFCF5] px-4 py-3 sm:px-5">
        <p className="text-xs font-semibold">{template.name}</p>
        <p className="mt-1 text-[11px] leading-5 text-neutral-600">{template.promise}</p>
        <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-neutral-500">{template.artDirection}</p>
        <p className="mt-2 text-[9px] uppercase tracking-[.14em] text-neutral-400">{template.bestFor}</p>
      </div>
    </button>
  )
}

export default function SellerShowroomsPage() {
  const router = useRouter()
  const [selected, setSelected] = useState(SHOWROOM_TEMPLATES[0].id)
  const [step, setStep] = useState(1)
  const [vertical, setVertical] = useState('all')
  const [title, setTitle] = useState('')
  const [headline, setHeadline] = useState('')
  const [introduction, setIntroduction] = useState('')
  const [story, setStory] = useState('')
  const [sections, setSections] = useState<SectionDraft[]>([])
  const [sectionsDirty, setSectionsDirty] = useState(false)
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [coverPhotoUrl, setCoverPhotoUrl] = useState('')
  const [logoUrl, setLogoUrl] = useState('')
  const [primaryColor, setPrimaryColor] = useState('#0B2E24')
  const [accentColor, setAccentColor] = useState('#E9B824')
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
  const chosen = useMemo(() => SHOWROOM_TEMPLATES.find((item) => item.id === selected) || SHOWROOM_TEMPLATES[0], [selected])
  const visibleTemplates = useMemo(() => SHOWROOM_TEMPLATES.filter((item) =>
    (vertical === 'all' || item.vertical === vertical) &&
    `${item.name} ${item.bestFor} ${item.vertical}`.toLowerCase().includes(search.trim().toLowerCase())
  ), [search, vertical])
  const templatePreviewImages = useMemo(
    () => [...new Set([coverPhotoUrl, ...photos, ...products.flatMap((product) => product.photos)].filter((url): url is string => Boolean(url)))].slice(0, 4),
    [coverPhotoUrl, photos, products],
  )

  useEffect(() => {
    let active = true
    Promise.all([
      apiFetch<ApiResponse>('/api/showrooms'),
      apiFetch<ProductResponse>('/api/showrooms/products'),
    ]).then(([showroomData, productData]) => {
      if (!active) return
      setShowrooms(showroomData.showrooms)
      setProducts(productData.products)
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
        setPrimaryColor(existing.primaryColor || '#0B2E24')
        setAccentColor(existing.accentColor || '#E9B824')
        setCoverPhotoUrl(existing.coverPhotoUrl || '')
        setPhotos(existing.photos || [])
        setListingIds(existing.listingIds || [])
        setExpectedUpdatedAt(existing.updatedAt)
        setSections((existing.sections || []).map((section, index) => ({
          key: 'existing-' + index + '-' + crypto.randomUUID(),
          heading: section.heading || '',
          body: section.body || '',
          photoUrl: section.photoUrl ?? null,
        })))
        setSectionsDirty(false)
        setConflict(false)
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

  function updateSection(index: number, patch: Partial<Omit<SectionDraft, 'key'>>) {
    setSections((current) => current.map((section, itemIndex) => itemIndex === index ? { ...section, ...patch } : section))
    setSectionsDirty(true)
  }

  function addSection() {
    setSections((current) => {
      if (current.length >= 8) return current
      return [...current, { key: crypto.randomUUID(), heading: '', body: '', photoUrl: null }]
    })
    setSectionsDirty(true)
  }

  function removeSection(index: number) {
    setSections((current) => current.filter((_, itemIndex) => itemIndex !== index))
    setSectionsDirty(true)
  }

  function moveSection(index: number, direction: -1 | 1) {
    setSections((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      const selected = next[index]
      next[index] = next[target]
      next[target] = selected
      return next
    })
    setSectionsDirty(true)
  }

  async function uploadSectionPhoto(index: number, file?: File) {
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file, file.name)
      const result = await apiFetch<Upload>('/api/upload/local', { method: 'POST', body: form })
      updateSection(index, { photoUrl: result.url })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Section photo upload failed. Please try again.')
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
      const sectionPayload = sections.map((section) => ({
        heading: section.heading.trim() || undefined,
        body: section.body.trim() || undefined,
        photoUrl: section.photoUrl,
      }))
      const payload = {
        templateId: selected,
        title: title.trim() || chosen.name,
        headline: headline.trim() || null,
        introduction: introduction.trim() || null,
        story: story.trim() || null,
        ...(!editingId || sectionsDirty ? { sections: sectionPayload } : {}),
        ...(editingId && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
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
      const message = err instanceof Error ? err.message : 'Your showroom could not be saved.'
      if (message.includes('This showroom changed after you opened it')) setConflict(true)
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  function toggleProduct(id: string) {
    setListingIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
  }

  return (
    <main className="min-h-screen bg-[#F6F1E4] text-[#24251f]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex items-center justify-between gap-4">
          <a href="/" className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#0B2E24]">Mudaala <span className="px-1 text-neutral-400">/</span> Your shop</a>
          <div className="flex items-center gap-2"><a href="/#/business" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-black/15 bg-[#FFFCF5] px-4 text-xs font-semibold text-[#34362f] transition hover:border-[#0B2E24] hover:text-[#0B2E24]" aria-label="Back to seller dashboard"><span aria-hidden="true">←</span> Back to dashboard</a></div>
        </div>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-[10px] uppercase tracking-[.2em] text-neutral-500">Your shop, presented your way</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">{editingId ? 'Edit your showroom' : 'Create your showroom'}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-neutral-600">Choose a design, add the photos and words you want customers to see, then share your showroom on Mudaala. Your products and customer enquiries stay on Mudaala.</p></div>
        </div>

        {step === 1 && showrooms.length > 0 && <section className="mt-9 rounded-2xl border border-black/10 bg-[#FFFCF5] p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Your showrooms</h2><span className="text-xs text-neutral-400">{showrooms.length}</span></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{showrooms.map((item) => { const destination = item.status === 'PUBLISHED' ? '/showroom/' + item.slug : '/seller/showrooms/' + item.slug + '/preview'; return <article key={item.id} className="group flex items-stretch overflow-hidden rounded-xl border border-black/10 transition hover:border-[#0B2E24]/50 hover:bg-[#faf9f6]"><a href={destination} target={item.status === 'PUBLISHED' ? '_blank' : undefined} rel={item.status === 'PUBLISHED' ? 'noreferrer' : undefined} aria-label={`Open ${item.title} showroom`} className="flex min-w-0 flex-1 items-center justify-between gap-3 p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B2E24]"><div className="min-w-0"><p className="truncate text-sm font-medium">{item.title}</p><p className="mt-1 text-[10px] uppercase tracking-wider text-neutral-400">{item.status}</p></div><span aria-hidden="true" className="shrink-0 text-sm text-[#0B2E24] transition-transform group-hover:translate-x-0.5">↗</span></a><div className="flex shrink-0 items-center border-l border-black/10 px-3"><a className="text-xs font-semibold text-[#0B2E24] hover:underline" href={'/seller/showrooms?edit=' + item.id}>Edit</a></div></article> })}</div></section>}

        <section className={step === 1 ? 'mt-10' : 'hidden'}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 1</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Choose a design</h2><p className="mt-1 text-xs text-neutral-500" aria-live="polite">Showing {visibleTemplates.length} of {SHOWROOM_TEMPLATES.length} designs</p></div>
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-end sm:justify-end">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-neutral-600">
                <span>Find a design</span>
                <input aria-label="Find a showroom design" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search designs or shop types" className="min-h-11 w-full rounded-xl border border-black/10 bg-[#FFFCF5] px-3 text-sm text-[#24251f] outline-none focus:border-[#0B2E24]" />
              </label>
              <label className="flex shrink-0 flex-col gap-1 text-xs font-medium text-neutral-600">
                <span>Shop type</span>
                <select aria-label="Filter showroom designs by shop type" value={vertical} onChange={(event) => setVertical(event.target.value)} className="min-h-11 min-w-36 rounded-xl border border-black/10 bg-[#FFFCF5] px-3 text-sm text-[#24251f] outline-none focus:border-[#0B2E24]">
                  <option value="all">All designs</option>
                  <option value="fashion">Fashion</option>
                  <option value="beauty">Beauty</option>
                  <option value="electronics">Electronics</option>
                  <option value="furniture">Furniture</option>
                  <option value="jewellery">Jewellery</option>
                  <option value="footwear">Footwear</option>
                  <option value="home">Home</option>
                  <option value="food">Food</option>
                  <option value="craft">Craft</option>
                  <option value="general">General</option>
                </select>
              </label>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {visibleTemplates.length ? visibleTemplates.map((template) => <TemplateCard key={template.id} template={template} selected={selected === template.id} onSelect={() => setSelected(template.id)} previewImages={templatePreviewImages} />) : (
              <div role="status" className="col-span-full rounded-2xl border border-dashed border-black/15 bg-[#FFFCF5] px-5 py-8 text-center">
                <p className="text-sm font-medium">No designs match these filters.</p>
                <button type="button" onClick={() => { setSearch(''); setVertical('all') }} className="mt-3 text-xs font-semibold text-[#0B2E24] underline underline-offset-4">Clear filters</button>
              </div>
            )}
          </div>
        </section>

        <section className="mx-auto mt-8 grid w-full max-w-3xl grid-cols-1 gap-6">
          <div className={step === 2 ? 'rounded-2xl border border-black/10 bg-[#FFFCF5] p-5 sm:p-7' : 'hidden'}>
            <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 2</p><h2 className="mt-1 text-2xl font-semibold">Your shop story</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Your shop name and shop code come from your Mudaala profile. Add only the words you want customers to see.</p>
            <label className="mt-6 block text-xs font-medium">Showroom title</label><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. The new season collection" maxLength={100} className="mt-2 w-full rounded-xl border border-black/10 bg-[#faf9f6] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
            <details className="mt-5 rounded-xl border border-black/10 bg-[#faf9f6]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold">Add more shop details <span className="text-[10px] font-normal text-neutral-400">Optional</span></summary>
              <div className="border-t border-black/10 p-4">
                <label className="block text-xs font-medium">Main heading <span className="font-normal text-neutral-400">(optional)</span></label><input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="A line customers should remember" maxLength={140} className="mt-2 w-full rounded-xl border border-black/10 bg-[#FFFCF5] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
                <label className="mt-4 block text-xs font-medium">Welcome message <span className="font-normal text-neutral-400">(optional)</span></label><textarea value={introduction} onChange={(event) => setIntroduction(event.target.value)} placeholder="What should people know when they arrive?" maxLength={1000} rows={3} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-[#FFFCF5] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
                <label className="mt-4 block text-xs font-medium">About your shop <span className="font-normal text-neutral-400">(optional)</span></label><textarea value={story} onChange={(event) => setStory(event.target.value)} placeholder="Your story, what you make or what makes your shop different" maxLength={5000} rows={4} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-[#FFFCF5] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
                <div className="mt-5 border-t border-black/10 pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-semibold">Shop story sections <span className="font-normal text-neutral-400">({sections.length}/8)</span></p>
                    <button type="button" disabled={sections.length >= 8} onClick={addSection} className="rounded-full border border-black/15 px-3 py-2 text-[10px] font-semibold disabled:opacity-40">Add section</button>
                  </div>
                  {sections.length === 0 ? <p className="mt-3 text-xs text-neutral-500">No sections yet. Add one only when you have more to tell customers.</p> : (
                    <div className="mt-3 space-y-4">
                      {sections.map((section, index) => (
                        <div key={section.key} className="rounded-xl border border-black/10 bg-[#FFFCF5] p-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Section {index + 1}</p>
                            <div className="flex items-center gap-3 text-[10px]">
                              <button type="button" disabled={index === 0} onClick={() => moveSection(index, -1)} className="font-medium disabled:opacity-30">Move up</button>
                              <button type="button" disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)} className="font-medium disabled:opacity-30">Move down</button>
                              <button type="button" onClick={() => removeSection(index)} className="font-medium text-red-700">Remove</button>
                            </div>
                          </div>
                          <label className="mt-3 block text-xs font-medium">Section heading</label>
                          <input aria-label={'Section ' + (index + 1) + ' heading'} value={section.heading} onChange={(event) => updateSection(index, { heading: event.target.value })} placeholder="e.g. Made for everyday living" maxLength={100} className="mt-2 w-full rounded-xl border border-black/10 bg-[#faf9f6] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
                          <label className="mt-3 block text-xs font-medium">Section text</label>
                          <textarea aria-label={'Section ' + (index + 1) + ' text'} value={section.body} onChange={(event) => updateSection(index, { body: event.target.value })} placeholder="A little more about this collection, product or offer" maxLength={1200} rows={3} className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-[#faf9f6] px-4 py-3 text-sm outline-none focus:border-[#0B2E24]" />
                          <div className="mt-3 flex flex-wrap items-center gap-3">
                            {section.photoUrl ? (
                              <>
                                <span className="relative h-14 w-14 overflow-hidden rounded-lg"><Image src={section.photoUrl} alt={'Section ' + (index + 1) + ' photo'} fill unoptimized sizes="56px" className="object-cover" /></span>
                                <button type="button" onClick={() => updateSection(index, { photoUrl: null })} className="text-[10px] font-medium text-red-700">Remove section photo</button>
                              </>
                            ) : null}
                            <label className="cursor-pointer rounded-full border border-black/15 px-3 py-2 text-[10px] font-semibold hover:border-[#0B2E24]">{uploading ? 'Uploading…' : section.photoUrl ? 'Replace photo' : 'Add section photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadSectionPhoto(index, event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </details>
          </div>

          <div className="space-y-6">
            <div className={step === 3 ? 'rounded-2xl border border-black/10 bg-[#FFFCF5] p-5 sm:p-7' : 'hidden'}>
              <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 3</p><h2 className="mt-1 text-2xl font-semibold">Choose your photos</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Choose the cover and story photos shown around your shop. Linked products keep the photos already on their Mudaala listings.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr]">
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-black/20 bg-[#faf9f6] p-4 text-xs hover:border-[#0B2E24]">{logoUrl ? <span className="relative h-10 w-10 overflow-hidden rounded-full"><Image src={logoUrl} alt="Shop logo" fill unoptimized sizes="40px" className="object-cover" /></span> : <span className="grid h-10 w-10 place-items-center rounded-full bg-black/5 text-lg">＋</span>}<span>{uploading ? 'Uploading…' : 'Add your shop logo'}<span className="mt-1 block text-[10px] text-neutral-400">Optional</span></span><input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
                <div className="rounded-xl border border-black/10 bg-[#faf9f6] p-4"><p className="text-xs font-medium">Your brand colours</p><div className="mt-3 flex gap-4"><label className="flex items-center gap-2 text-[10px] text-neutral-500">Main<input type="color" value={primaryColor} onChange={(event) => setPrimaryColor(event.target.value)} className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent" /></label><label className="flex items-center gap-2 text-[10px] text-neutral-500">Accent<input type="color" value={accentColor} onChange={(event) => setAccentColor(event.target.value)} className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent" /></label></div></div>
              </div>
              <label className="mt-4 flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-black/20 bg-[#faf9f6] px-4 py-6 text-sm hover:border-[#0B2E24]">{uploading ? 'Uploading photo…' : '＋ Add a showroom photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadPhoto(event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
              {(coverPhotoUrl || photos.length > 0) && <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {coverPhotoUrl && <div className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-lg"><Image src={coverPhotoUrl} alt="Selected showroom cover" fill unoptimized sizes="120px" className="object-cover" /><span className="absolute bottom-1 left-1 rounded bg-black/65 px-2 py-1 text-[9px] text-white">Cover image</span></div><button type="button" onClick={() => { const next = photos[0] || ''; setPhotos((current) => current.slice(1)); setCoverPhotoUrl(next) }} className="mt-2 text-[10px] font-medium text-red-700">Remove cover</button></div>}
                {photos.map((photo, index) => <div key={photo} className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-lg"><Image src={photo} alt={`Showroom photo ${index + 2}`} fill unoptimized sizes="120px" className="object-cover" /></div><div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]"><button type="button" onClick={() => chooseCover(photo)} className="font-semibold text-[#0B2E24]">Use as cover</button><button type="button" disabled={index === 0} onClick={() => movePhoto(index, -1)} className="disabled:opacity-30">Move left</button><button type="button" disabled={index === photos.length - 1} onClick={() => movePhoto(index, 1)} className="disabled:opacity-30">Move right</button><button type="button" onClick={() => removePhoto(photo)} className="text-red-700">Remove</button></div></div>)}
              </div>}
              <p className="mt-3 text-[10px] text-neutral-400">JPEG, PNG or WebP · up to 8 MB each</p>
            </div>

            <div className={step === 4 ? 'rounded-2xl border border-black/10 bg-[#FFFCF5] p-5 sm:p-7' : 'hidden'}>
              <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step 4</p><h2 className="mt-1 text-2xl font-semibold">Link your products</h2><p className="mt-2 text-xs leading-5 text-neutral-500">Choose which existing Mudaala products belong in this showroom. Nothing is added automatically.</p>
              <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">{products.length ? products.map((product) => <label key={product.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/10 p-3"><input type="checkbox" checked={listingIds.includes(product.id)} onChange={() => toggleProduct(product.id)} className="h-4 w-4 accent-[#0B2E24]" />{product.photos[0] && <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg"><Image src={product.photos[0]} alt="" fill unoptimized sizes="44px" className="object-cover" /></span>}<span className="min-w-0"><span className="block truncate text-xs font-medium">{product.title}</span><span className="mt-1 block text-[10px] text-neutral-400">{product.category} · {product.price === null ? 'Ask seller' : `${new Intl.NumberFormat('en-UG').format(product.price)} ${product.currency}`}</span></span></label>) : <p className="rounded-xl bg-[#faf9f6] p-4 text-xs text-neutral-500">No active products yet. You can still save your showroom and link products later.</p>}</div>
              <p className="mt-3 text-[10px] text-neutral-400">{listingIds.length} selected · Customers open each product's existing Mudaala listing.</p>
            </div>
          </div>
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/10 bg-[#FFFCF5] p-5 sm:p-7">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[.18em] text-neutral-500">Step {step} of 4</p>
            <p className="mt-1 text-sm font-semibold">{chosen.name}</p>
            <p className="mt-1 text-xs text-neutral-500">{chosen.promise}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {step > 1 ? <button type="button" onClick={() => setStep((current) => Math.max(1, current - 1))} className="rounded-full border border-black/15 px-5 py-3 text-xs font-semibold">Back</button> : null}
            {step < 4 ? <button type="button" onClick={() => setStep((current) => Math.min(4, current + 1))} className="rounded-full bg-[#0B2E24] px-6 py-3 text-xs font-semibold text-white">Continue</button> : (
              <>
                <button type="button" disabled={busy || uploading || loading} onClick={() => void create('DRAFT')} className="rounded-full border border-black/15 px-5 py-3 text-xs font-semibold disabled:opacity-40">{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save draft'}</button>
                <button type="button" disabled={busy || uploading || loading || (!coverPhotoUrl && photos.length === 0)} onClick={() => void create('PUBLISHED')} className="rounded-full bg-[#0B2E24] px-6 py-3 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : editingId ? 'Save and publish' : 'Publish showroom'}</button>
              </>
            )}
          </div>
          {step === 4 && !coverPhotoUrl && photos.length === 0 ? <p role="status" className="w-full text-xs text-neutral-500">Add at least one showroom photo to publish. You can save a draft now and finish it later.</p> : null}
        </div>
        {error && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><p>{error}</p>{conflict ? <button type="button" onClick={() => window.location.reload()} className="mt-2 font-semibold underline underline-offset-2">Reload the latest version</button> : null}</div>}
        {loading && <p className="mt-4 text-xs text-neutral-500">Loading your shop and active products…</p>}
      </div>
    </main>
  )
}
