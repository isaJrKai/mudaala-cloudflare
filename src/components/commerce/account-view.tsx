'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, Check, Circle, Info, Link2, User, Store, MapPin, LayoutDashboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { useToast } from '@/hooks/use-toast'
import { apiGet, apiPut } from '@/lib/client'
import type { BusinessProfileT, SessionUser } from '@/lib/client'
import { businessProfileSchema, fieldErrors, MOMO_NETWORKS } from '@/lib/validation'
import { CATEGORIES, countryDef } from '@/lib/constants'
import { copy } from '@/lib/copy'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { formatPhonePretty } from '@/lib/format'
import { PhotoPicker } from './photo-picker'
import { ListingListSkeleton } from './skeletons'
import { ErrorState } from './listings-browse'

const WEEK_DAYS = [
  { value: 'Mon', label: 'Monday' },
  { value: 'Tue', label: 'Tuesday' },
  { value: 'Wed', label: 'Wednesday' },
  { value: 'Thu', label: 'Thursday' },
  { value: 'Fri', label: 'Friday' },
  { value: 'Sat', label: 'Saturday' },
  { value: 'Sun', label: 'Sunday' },
] as const

function scrollToProfileSection(event: React.MouseEvent<HTMLAnchorElement>, sectionId: string) {
  event.preventDefault()
  const section = document.getElementById(sectionId)
  if (!section) return
  const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  section.scrollIntoView({ behavior, block: 'start' })
}

function formatScheduleTime(value: string): string {
  const [hourText, minuteText] = value.split(':')
  const hour = Number(hourText)
  const minute = Number(minuteText)
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return value
  const period = hour >= 12 ? 'pm' : 'am'
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${period}`
}

function formatScheduleDays(days: string[]): string {
  const ordered = WEEK_DAYS.map((day) => day.value).filter((day) => days.includes(day))
  if (ordered.length === 7) return 'Daily'
  if (ordered.join(',') === 'Mon,Tue,Wed,Thu,Fri') return 'Weekdays'
  if (ordered.join(',') === 'Mon,Tue,Wed,Thu,Fri,Sat') return 'Mon-Sat'

  const groups: string[][] = []
  for (const day of ordered) {
    const dayIndex = WEEK_DAYS.findIndex((option) => option.value === day)
    const lastGroup = groups[groups.length - 1]
    const previousIndex = lastGroup ? WEEK_DAYS.findIndex((option) => option.value === lastGroup[lastGroup.length - 1]) : -2
    if (lastGroup && dayIndex === previousIndex + 1) lastGroup.push(day)
    else groups.push([day])
  }
  return groups.map((group) => group.length >= 3
    ? `${group[0]}-${group[group.length - 1]}`
    : group.join(', ')).join(', ')
}

function parseScheduleDays(label: string): string[] | null {
  if (label === 'Daily') return WEEK_DAYS.map((day) => day.value)
  if (label === 'Weekdays') return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  if (label === 'Mon-Sat') return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  const selected = new Set<string>()
  for (const part of label.split(',').map((value) => value.trim())) {
    const range = part.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)-(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)
    if (range) {
      const start = WEEK_DAYS.findIndex((day) => day.value === range[1])
      const end = WEEK_DAYS.findIndex((day) => day.value === range[2])
      if (start < 0 || end < start) return null
      for (let index = start; index <= end; index++) selected.add(WEEK_DAYS[index].value)
    } else if (WEEK_DAYS.some((day) => day.value === part)) selected.add(part)
    else return null
  }
  return selected.size ? WEEK_DAYS.map((day) => day.value).filter((day) => selected.has(day)) : null
}

function parseScheduleTime(label: string): string | null {
  const match = label.match(/^(\d{1,2}):(\d{2}) (am|pm)$/i)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null
  let normalizedHour = hour % 12
  if (match[3].toLowerCase() === 'pm') normalizedHour += 12
  return `${String(normalizedHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function parseOpeningHoursSchedule(value: string): { days: string[]; opening: string; closing: string } | null {
  const match = value.match(/^(.+), (\d{1,2}:\d{2} (?:am|pm)) - (\d{1,2}:\d{2} (?:am|pm))$/i)
  if (!match) return null
  const days = parseScheduleDays(match[1])
  const opening = parseScheduleTime(match[2])
  const closing = parseScheduleTime(match[3])
  return days && opening && closing ? { days, opening, closing } : null
}

interface ProfileFormState {
  businessName: string
  photoUrl: string
  coverPhotoUrl: string
  websiteUrl: string
  category: string
  description: string
  county: string
  area: string
  phone: string
  whatsapp: string
  hours: string
  /** 'none' when the shop takes mobile money on their number alone. */
  momoNetwork: string
  momoCode: string
  /** The name the code brings on the telco's confirm screen. Empty when
   *  the shop has not told us (and hidden until a code is entered). */
  momoName: string
}

// Debounce a changing value (shop-name typing) without setState-in-effect:
// the update happens inside the timer callback, never synchronously.
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(t)
  }, [value, delayMs])
  return debounced
}

// Account: sign-in state, optional business profile, links to settings.
export function AccountView() {
  const router = useRouter()
  const { user, isLoading } = useSession()
  const { setAuthOpen } = useAppStore()

  if (isLoading) return <ListingListSkeleton count={2} />

  if (!user) {
    return (
      <div className="rounded-lg border bg-card p-6 text-center">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <User className="size-5" aria-hidden />
        </span>
        <h1 className="mt-3 text-lg font-semibold">You are browsing as a visitor</h1>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          Sign in to buy, save products, follow shops, get alerts and manage your account.
        </p>
        <Button className="mt-4" onClick={() => setAuthOpen(true)}>
          Sign in or create account
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground">
          {user.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <span className="truncate">{user.name}</span>
            {user.isAdmin ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/25 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700" title="Verified Mudaala administrator">
                <BadgeCheck className="size-3.5" aria-hidden /> Admin
              </span>
            ) : null}
          </h1>
          <p className="text-sm text-muted-foreground">{formatPhonePretty(user.phone)}</p>
        </div>
      </div>

      {user.isAdmin ? (
        <Button variant="outline" className="gap-1.5" onClick={() => router.push('/admin')}>
          <LayoutDashboard className="size-4" aria-hidden /> Admin dashboard
        </Button>
      ) : null}

      <Separator />

      <BusinessProfileSection key={user.id} user={user} />


    </div>
  )
}

function BusinessProfileSection({ user }: { user: SessionUser }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error, refetch } = useQuery({
    // Profile data is session-bound: never reuse one merchant's cache for another account.
    queryKey: ['profile', user.id],
    queryFn: () => apiGet<{ profile: BusinessProfileT | null }>('/api/profile'),
  })

  const [form, setForm] = useState<ProfileFormState>({
    businessName: '',
    photoUrl: '',
    coverPhotoUrl: '',
    websiteUrl: '',
    category: 'none',
    description: '',
    county: 'none',
    area: '',
    phone: user.phone,
    whatsapp: '',
    hours: '',
    momoNetwork: 'none',
    momoCode: '',
    momoName: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [scheduleDays, setScheduleDays] = useState<string[]>([])
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [showCustomHours, setShowCustomHours] = useState(false)
  const [showPaymentDetails, setShowPaymentDetails] = useState(false)
  const [openingTime, setOpeningTime] = useState('09:00')
  const [closingTime, setClosingTime] = useState('17:00')
  const [hoursScheduleError, setHoursScheduleError] = useState('')
  const [busy, setBusy] = useState(false)
  // Scope the explicit shop-creation intent to the active account so it
  // cannot leak when someone signs out and another person signs in.
  const [shopSetupStartedForUserId, setShopSetupStartedForUserId] = useState<string | null>(null)
  const shopSetupStarted = shopSetupStartedForUserId === user.id
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null)
  const [codeCopied, setCodeCopied] = useState(false)
  const codeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (codeTimer.current) clearTimeout(codeTimer.current)
  }, [])

  useEffect(() => {
    if (!data || hydratedUserId === user.id) return
    const timer = window.setTimeout(() => {
      const p = data.profile
      setForm({
        businessName: p?.businessName ?? user.name,
        photoUrl: p?.photoUrl ?? '',
        coverPhotoUrl: p?.coverPhotoUrl ?? '',
        websiteUrl: p?.websiteUrl ?? '',
        category: p?.category ?? 'none',
        description: p?.description ?? '',
        county: p?.county ?? 'none',
        area: p?.area ?? '',
        phone: p?.phone ?? user.phone,
        whatsapp: p?.whatsapp ?? '',
        hours: p?.hours ?? '',
        momoNetwork: p?.momoNetwork ?? 'none',
        momoCode: p?.momoMerchantCode ?? '',
        momoName: p?.momoMerchantName ?? '',
      })
      setShowPaymentDetails(Boolean(p?.momoMerchantCode || p?.momoNetwork))
      const savedSchedule = parseOpeningHoursSchedule(p?.hours ?? '')
      if (savedSchedule) {
        setScheduleDays(savedSchedule.days)
        setOpeningTime(savedSchedule.opening)
        setClosingTime(savedSchedule.closing)
      }
      setShowCustomHours(Boolean(p?.hours && !savedSchedule))
      setHydratedUserId(user.id)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [data, hydratedUserId, user.id, user.name, user.phone])

  // Live same-name guard: while the seller types a shop name that another
  // shop already uses, say so gently and point at the fix (add your area).
  // Their own saved name never triggers it; the check skips while typing.
  // Hooks stay above the early returns - they run on every render.
  const savedName = (data?.profile?.businessName ?? '').trim()
  const currentName = form.businessName.trim()
  const debouncedName = useDebounced(currentName, 450)
  const checkedName = debouncedName.length >= 2 && debouncedName !== savedName ? debouncedName : ''
  const { data: nameCheck } = useQuery({
    queryKey: ['check-shop-name', checkedName],
    queryFn: () =>
      apiGet<{ taken: boolean; matches: { area: string | null; county: string | null }[] }>(
        `/api/shops/check-name?name=${encodeURIComponent(checkedName)}&exclude=${user.id}`,
      ),
    enabled: Boolean(data?.profile || shopSetupStarted) && checkedName !== '',
    staleTime: 30_000,
  })

  if (isLoading) return <ListingListSkeleton count={1} />
  if (isError) return <ErrorState message={error instanceof Error ? error.message : 'Could not load profile'} onRetry={() => refetch()} />
  // Do not expose or allow saving another account's form while this user's profile hydrates.
  if (hydratedUserId !== user.id) return <ListingListSkeleton count={1} />

  if (!data?.profile && !shopSetupStarted) {
    return (
      <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="buyer-account-heading">
        <div className="flex items-center gap-2">
          <User className="size-5 text-primary" aria-hidden />
          <h2 id="buyer-account-heading" className="text-base font-semibold">Your Mudaala account</h2>
        </div>
        <p className="text-sm text-muted-foreground">Your account is ready. You can browse shops, buy products, save items and follow sellers without owning a shop.</p>
        <div className="rounded-lg border border-dashed p-3.5">
          <p className="text-sm font-semibold">Want to sell on Mudaala?</p>
          <p className="mt-1 text-xs text-muted-foreground">Create a shop only when you are ready to offer products or services. You can keep using Mudaala as a buyer without setting one up.</p>
          <Button type="button" className="mt-3 gap-2" onClick={() => setShopSetupStartedForUserId(user.id)}>
            <Store className="size-4" aria-hidden /> Create a shop
          </Button>
        </div>
      </section>
    )
  }

  const nameClash = checkedName !== '' && nameCheck?.taken === true
  const clashPlace = [nameCheck?.matches?.[0]?.area, nameCheck?.matches?.[0]?.county].filter(Boolean).join(', ')

  // The shop's public web link: window origin + /s/{code}. Derived during
  // render like the in-app ad share - the profile query only runs in the
  // browser, so the origin is always real by the time a code exists.
  const shopCode = data?.profile?.shopCode ?? null
  const shopUrl = shopCode ? `${window.location.origin}/s/${shopCode}` : null

  async function copyShopLink() {
    if (!shopUrl) return
    try {
      await navigator.clipboard.writeText(shopUrl)
      setCodeCopied(true)
      if (codeTimer.current) clearTimeout(codeTimer.current)
      codeTimer.current = setTimeout(() => setCodeCopied(false), 1500)
    } catch {
      // Clipboard denied - the full link sits in the row as text, one
      // long-press away from the manual path.
    }
  }

  function set<K extends keyof ProfileFormState>(key: K, value: ProfileFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => {
      if (!e[key]) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  function chooseScheduleDays(days: string[]) {
    setScheduleDays(WEEK_DAYS.map((day) => day.value).filter((day) => days.includes(day)))
    setHoursScheduleError('')
  }

  function toggleScheduleDay(day: string) {
    setScheduleDays((current) => current.includes(day)
      ? current.filter((value) => value !== day)
      : WEEK_DAYS.map((option) => option.value).filter((value) => value === day || current.includes(value)))
    setHoursScheduleError('')
  }

  function applyOpeningHoursSchedule() {
    if (scheduleDays.length === 0 || !openingTime || !closingTime) {
      setHoursScheduleError('Choose at least one day, an opening time, and a closing time.')
      return
    }
    if (closingTime <= openingTime) {
      setHoursScheduleError('Closing time must be after opening time. Use the text option for overnight hours.')
      return
    }
    const dayLabel = formatScheduleDays(scheduleDays)
    set('hours', `${dayLabel}, ${formatScheduleTime(openingTime)} - ${formatScheduleTime(closingTime)}`)
    setHoursScheduleError('')
    setScheduleOpen(false)
    setShowCustomHours(false)
  }

  // Radix Select fires onValueChange('') during hydration whenever the
  // controlled value is not yet in its item registry (the content portal is
  // unmounted while closed), which used to wipe category, county and now
  // momoNetwork to '' on a fresh page load - and made Save fail with raw
  // zod errors. Ignore the spurious reset; only a real pick gets through.
  // The SelectValue children below keep the current value VISIBLE while the
  // registry is still empty.
  const onSelect = (key: 'category' | 'county' | 'momoNetwork') => (v: string) => {
    if (v !== '') set(key, v)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErrors({})

    const momoCode = form.momoCode.trim()
    const payload = {
      businessName: form.businessName,
      photoUrl: form.photoUrl.trim() === '' ? null : form.photoUrl.trim(),
      coverPhotoUrl: form.coverPhotoUrl.trim() === '' ? null : form.coverPhotoUrl.trim(),
      websiteUrl: form.websiteUrl.trim() === '' ? null : form.websiteUrl.trim(),
      category: !form.category || form.category === 'none' ? null : form.category,
      description: form.description.trim() === '' ? null : form.description.trim(),
      county: !form.county || form.county === 'none' ? null : form.county,
      area: form.area.trim() === '' ? null : form.area.trim(),
      phone: form.phone,
      whatsapp: form.whatsapp.trim() === '' ? null : form.whatsapp.trim(),
      hours: form.hours.trim() === '' ? null : form.hours.trim(),
      // The merchant identity is one bundle: code, network, and the name
      // the code brings. No code means none of the three go out, so a
      // cleared code can never leave a name stranded behind it.
      momoMerchantCode: momoCode === '' ? null : momoCode,
      momoNetwork: momoCode === '' ? null : form.momoNetwork === 'none' ? null : form.momoNetwork,
      momoMerchantName: momoCode === '' || form.momoName.trim() === '' ? null : form.momoName.trim(),
    }
    const parsed = businessProfileSchema.safeParse(payload)
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }

    setBusy(true)
    try {
      await apiPut('/api/profile', parsed.data)
      await queryClient.invalidateQueries({ queryKey: ['profile', user.id] })
      // The public shop page is cached separately from the seller's profile.
      // Invalidate it after saving so a newly uploaded cover photo is fetched
      // again when the owner opens their public shop in the same session.
      await queryClient.invalidateQueries({ queryKey: ['shop', user.id] })
      await queryClient.invalidateQueries({ queryKey: ['featured-shop'] })
      toast({ title: 'Shop saved', description: 'Your listings now show this name and information.' })
    } catch (err) {
      const withFields = err as Error & { fields?: Record<string, string> }
      if (withFields.fields) setErrors(withFields.fields)
      else toast({ title: 'Could not save profile', description: withFields.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-7">
      <header className="space-y-1">
        <h2 className="flex items-center gap-1.5 text-base font-semibold"><Store className="size-4" aria-hidden /> {data?.profile ? 'My Shop' : 'Create your shop'}</h2>
        <p className="text-sm text-muted-foreground">This shop is separate from your personal account. Buyers see its name and details when you publish offers.</p>
        {shopCode && shopUrl ? (
          <div className="mt-2 rounded-md border bg-secondary/30 p-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-xs font-semibold tracking-widest text-foreground tabular-nums">{shopCode}</span>
              <a href={shopUrl} className="min-w-0 flex-1 truncate text-xs font-medium text-foreground underline-offset-2 hover:underline" title={shopUrl}>{shopUrl}</a>
              <button type="button" onClick={copyShopLink} className="press flex h-8 shrink-0 items-center gap-1.5 rounded-md border bg-card px-2.5 text-[13px] font-medium hover:bg-accent/50" aria-label="Copy your shop web link">
                {codeCopied ? <><Check className="size-3.5 text-emerald-700" aria-hidden /> Copied</> : <><Link2 className="size-3.5" aria-hidden /> Copy link</>}
              </button>
            </div>
          </div>
        ) : null}
      </header>

      <ShopChecklist form={form} />

      <nav aria-label="Shop profile sections" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <a href="#shop-identity-heading" onClick={(event) => scrollToProfileSection(event, 'shop-identity-heading')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-secondary">Identity</a>
        <a href="#shop-appearance-heading" onClick={(event) => scrollToProfileSection(event, 'shop-appearance-heading')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-secondary">Appearance</a>
        <a href="#shop-location-heading" onClick={(event) => scrollToProfileSection(event, 'shop-location-heading')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-secondary">Location & hours</a>
        <a href="#shop-contact-heading" onClick={(event) => scrollToProfileSection(event, 'shop-contact-heading')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-secondary">Contact</a>
        <a href="#shop-payment-heading" onClick={(event) => scrollToProfileSection(event, 'shop-payment-heading')} className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-secondary">Payment</a>
      </nav>

      <section className="scroll-mt-24 space-y-3" aria-labelledby="shop-identity-heading">
        <div>
          <h3 id="shop-identity-heading" className="text-sm font-semibold">Shop identity</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">The name, trade and description customers use to recognise your business.</p>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="bp-name">Shop name</Label>
            <Input id="bp-name" value={form.businessName} onChange={(e) => set('businessName', e.target.value)} maxLength={80} required />
            {errors.businessName ? <p role="alert" className="text-sm text-destructive">{errors.businessName}</p> : null}
            {nameClash ? (
              <p role="status" className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>Another shop already uses this name{clashPlace ? ` in ${clashPlace}` : ''}. You can still use it. Buyers tell shops apart by area and shop code. Add your <strong>Area / town</strong> below to make yours easy to recognise.</span>
              </p>
            ) : null}
          </div>
          <div className="max-w-xl space-y-1.5">
            <Label htmlFor="bp-category">Trade</Label>
            <Select value={form.category} onValueChange={onSelect('category')}>
              <SelectTrigger id="bp-category" aria-invalid={Boolean(errors.category)}>
                <SelectValue>{form.category === 'none' || !form.category ? 'Not specified' : (CATEGORIES.find((c) => c.key === form.category)?.label ?? form.category)}</SelectValue>
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="none">Not specified</SelectItem>
                {CATEGORIES.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {errors.category ? <p role="alert" className="text-sm text-destructive">{errors.category}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-desc">About the business</Label>
            <Textarea id="bp-desc" value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} maxLength={500} />
            {errors.description ? <p role="alert" className="text-sm text-destructive">{errors.description}</p> : null}
          </div>
        </div>
      </section>

      <section className="scroll-mt-24 space-y-3 border-t border-border/70 pt-5" aria-labelledby="shop-appearance-heading">
        <div>
          <h3 id="shop-appearance-heading" className="text-sm font-semibold">Appearance</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Use a recognisable shop image and a wider cover photo.</p>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div className="min-w-0 rounded-lg border bg-secondary/30 p-3">
            <p className="mb-2 text-sm font-medium">Shop profile photo</p>
            <PhotoPicker value={form.photoUrl ? [form.photoUrl] : []} onChange={(photos) => set('photoUrl', photos[0] ?? '')} max={1} single />
            <p className="mt-2 text-xs text-muted-foreground">Your logo or shop sign. Shown beside your shop name and on listings.</p>
          </div>
          <div className="min-w-0 rounded-lg border bg-secondary/30 p-3">
            <p className="mb-2 text-sm font-medium">Shop cover photo</p>
            <PhotoPicker value={form.coverPhotoUrl ? [form.coverPhotoUrl] : []} onChange={(photos) => set('coverPhotoUrl', photos[0] ?? '')} max={1} single cover />
            <p className="mt-2 text-xs text-muted-foreground">A wide photo of your shop, stall or products. Optional; your existing photo stays visible until you add one.</p>
          </div>
        </div>
      </section>

      <section className="scroll-mt-24 space-y-3 border-t border-border/70 pt-5" aria-labelledby="shop-location-heading">
        <div>
          <h3 id="shop-location-heading" className="text-sm font-semibold">Location & opening hours</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Help nearby customers recognise where and when to find your shop.</p>
        </div>
        <ShopLocationBlock profile={data?.profile ?? null} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bp-county">District / Region</Label>
            <Select value={form.county} onValueChange={onSelect('county')}>
              <SelectTrigger id="bp-county"><SelectValue>{form.county === 'none' || !form.county ? 'Not specified' : form.county}</SelectValue></SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="none">Not specified</SelectItem>
                {countryDef(user.country ?? 'UG').locations.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-area">Area / town</Label>
            <Input id="bp-area" value={form.area} onChange={(e) => set('area', e.target.value)} maxLength={80} />
            {errors.area ? <p role="alert" className="text-sm text-destructive">{errors.area}</p> : null}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Choose a weekly schedule once. Add a written note for split shifts or overnight hours.</p>
          {form.hours && !showCustomHours ? <p className="rounded-md bg-secondary/30 px-3 py-2 text-sm" aria-live="polite">Current hours: {form.hours}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" className="h-8" aria-expanded={scheduleOpen} aria-controls="bp-weekly-schedule" onClick={() => setScheduleOpen((open) => !open)}>
              {scheduleOpen ? 'Hide weekly schedule' : scheduleDays.length > 0 ? 'Edit weekly schedule' : 'Set weekly schedule'}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" aria-expanded={showCustomHours} aria-controls="bp-custom-hours" onClick={() => setShowCustomHours((open) => !open)}>
              {showCustomHours ? 'Hide written hours' : 'Enter hours as text'}
            </Button>
          </div>
          {scheduleOpen ? (
            <fieldset id="bp-weekly-schedule" className="rounded-md border bg-secondary/20 p-3" aria-label="Weekly opening schedule">
              <legend className="px-1 text-sm font-semibold">Weekly opening schedule</legend>
              <p className="text-xs text-muted-foreground">Choose a quick option or select the exact days your shop is open.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => chooseScheduleDays(WEEK_DAYS.map((day) => day.value))}>Daily</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => chooseScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])}>Weekdays</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => chooseScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])}>Mon-Sat</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => chooseScheduleDays([])}>Clear days</Button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {WEEK_DAYS.map((day) => (
                  <label key={day.value} className="flex min-h-10 items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm">
                    <input type="checkbox" aria-label={day.label} checked={scheduleDays.includes(day.value)} onChange={() => toggleScheduleDay(day.value)} className="size-4 shrink-0 accent-primary" />
                    <span>{day.label}</span>
                  </label>
                ))}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="bp-open-time">Opening time</Label><Input id="bp-open-time" type="time" value={openingTime} onChange={(event) => { setOpeningTime(event.target.value); setHoursScheduleError('') }} /></div>
                <div><Label htmlFor="bp-close-time">Closing time</Label><Input id="bp-close-time" type="time" value={closingTime} onChange={(event) => { setClosingTime(event.target.value); setHoursScheduleError('') }} /></div>
              </div>
              {hoursScheduleError ? <p className="mt-2 text-sm text-destructive" role="alert">{hoursScheduleError}</p> : null}
              <Button type="button" variant="secondary" className="mt-3 w-full sm:w-auto" onClick={applyOpeningHoursSchedule}>Use this schedule</Button>
            </fieldset>
          ) : null}
          {showCustomHours ? (
            <div id="bp-custom-hours" className="space-y-1.5 rounded-md border border-dashed p-3">
              <Label htmlFor="bp-hours">Written opening hours</Label>
              <Input id="bp-hours" value={form.hours} onChange={(event) => { set('hours', event.target.value); setHoursScheduleError('') }} maxLength={120} placeholder="e.g. Mon-Sat, 7am-6pm or evenings by appointment" />
              {errors.hours ? <p role="alert" className="text-sm text-destructive">{errors.hours}</p> : null}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">Opening hours are optional and shown on your shop page when provided.</p>
        </div>
      </section>

      <section className="scroll-mt-24 space-y-3 border-t border-border/70 pt-5" aria-labelledby="shop-contact-heading">
        <div>
          <h3 id="shop-contact-heading" className="text-sm font-semibold">Customer contact</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">The public ways customers can reach your business.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bp-phone">Contact phone</Label>
            <Input id="bp-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={form.phone} onChange={(e) => set('phone', e.target.value)} required />
            {errors.phone ? <p role="alert" className="text-sm text-destructive">{errors.phone}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-wa">WhatsApp</Label>
            <Input id="bp-wa" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={form.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} />
            {errors.whatsapp ? <p role="alert" className="text-sm text-destructive">{errors.whatsapp}</p> : null}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bp-website">Website URL <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="bp-website" type="url" inputMode="url" autoComplete="url" value={form.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} maxLength={2048} placeholder="https://yourshop.com" aria-invalid={Boolean(errors.websiteUrl)} />
            <p className="text-xs text-muted-foreground">Customers can visit your own website from your public Mudaala shop. Use a secure https:// link.</p>
            {errors.websiteUrl ? <p role="alert" className="text-sm text-destructive">{errors.websiteUrl}</p> : null}
          </div>
        </div>
      </section>

      <section className="scroll-mt-24 space-y-3 border-t border-border/70 pt-5" aria-labelledby="shop-payment-heading">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="shop-payment-heading" className="text-sm font-semibold">Payment details</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Optional mobile-money details shown to customers. They remain self-reported.</p>
          </div>
          <Button type="button" size="sm" variant="outline" aria-expanded={showPaymentDetails} aria-controls="shop-payment-fields" onClick={() => setShowPaymentDetails((open) => !open)}>
            {showPaymentDetails ? 'Hide details' : form.momoCode || form.momoNetwork !== 'none' ? 'Edit details' : 'Add payment details'}
          </Button>
        </div>
        {showPaymentDetails ? (
        <div id="shop-payment-fields" className="space-y-3">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bp-momo-network">{copy.pay.sellerNetworkLabel}</Label>
            <Select value={form.momoNetwork} onValueChange={onSelect('momoNetwork')}>
              <SelectTrigger id="bp-momo-network"><SelectValue>{form.momoNetwork === 'MTN' ? copy.pay.networkMTN : form.momoNetwork === 'AIRTEL' ? copy.pay.networkAirtel : copy.pay.sellerNone}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{copy.pay.sellerNone}</SelectItem>
                {MOMO_NETWORKS.map((network) => <SelectItem key={network} value={network}>{network === 'MTN' ? copy.pay.networkMTN : copy.pay.networkAirtel}</SelectItem>)}
              </SelectContent>
            </Select>
            {errors.momoNetwork ? <p role="alert" className="text-sm text-destructive">{errors.momoNetwork}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bp-momo-code">{copy.pay.sellerCodeLabel}</Label>
            <Input id="bp-momo-code" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={form.momoCode.replace(/\D/g, '')} onChange={(e) => set('momoCode', e.target.value.replace(/\D/g, ''))} maxLength={15} placeholder="e.g. 600200" />
            {errors.momoMerchantCode ? <p role="alert" className="text-sm text-destructive">{errors.momoMerchantCode}</p> : null}
          </div>
        </div>
        {form.momoCode.trim() !== '' ? (
          <div className="max-w-xl space-y-1.5">
            <Label htmlFor="bp-momo-name">{copy.pay.sellerNameLabel}</Label>
            <Input id="bp-momo-name" value={form.momoName} onChange={(e) => set('momoName', e.target.value)} maxLength={60} placeholder="e.g. Ntinda Home & Kitchen" />
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.pay.sellerNameHelper}</p>
            {errors.momoMerchantName ? <p role="alert" className="text-sm text-destructive">{errors.momoMerchantName}</p> : null}
          </div>
        ) : null}
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.pay.sellerNote}</p>
        </div>
        ) : null}
      </section>

      <div className="border-t border-border/70 pt-5">
        <Button type="submit" disabled={busy} className="press">{busy ? 'Saving…' : data?.profile ? 'Save shop' : 'Create shop'}</Button>
      </div>
    </form>
  )
}

// The seller's shop spot. The browser's permission prompt only ever appears
// because of an explicit tap - and the copy tells the seller to stand at the
// shop first. Everything degrades softly: denial and removal both leave the
// rest of the shop exactly as it was.
function ShopLocationBlock({ profile }: { profile: BusinessProfileT | null }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [phase, setPhase] = useState<'idle' | 'locating' | 'saving'>('idle')
  const [locError, setLocError] = useState(false)

  const saved = profile?.lat != null && profile?.lng != null
  const busy = phase !== 'idle'

  async function persist(lat: number | null, lng: number | null) {
    setPhase('saving')
    try {
      await apiPut('/api/profile/location', { lat, lng })
      await queryClient.invalidateQueries({ queryKey: ['profile', profile?.userId] })
      toast({
        title: lat === null ? 'Location removed' : 'Shop location saved',
        description: lat === null ? 'Buyers can still find you by your area and shop code.' : 'Buyers near your shop will see it first.',
      })
      setLocError(false)
    } catch (err) {
      toast({ title: 'Could not save location', description: err instanceof Error ? err.message : undefined, variant: 'destructive' })
    } finally {
      setPhase('idle')
    }
  }

  function capture() {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocError(true)
      return
    }
    setLocError(false)
    setPhase('locating')
    navigator.geolocation.getCurrentPosition(
      (pos) => persist(pos.coords.latitude, pos.coords.longitude),
      () => {
        setPhase('idle')
        setLocError(true)
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  return (
    <div className="rounded-lg border bg-secondary/30 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="size-4 text-primary" aria-hidden /> Shop location
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {saved
              ? 'Saved. Buyers nearby see your shop first. Your exact spot is never shown; distances stay approximate.'
              : 'Stand at your shop, then tap. The browser asks for permission once. Say yes and we save the spot. Nothing is tracked.'}
          </p>
        </div>
        {saved ? (
          <div className="flex shrink-0 gap-1.5">
            <Button type="button" variant="outline" size="sm" className="press" disabled={busy} onClick={capture}>
              {phase === 'locating' ? 'Finding…' : 'Update'}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground press" disabled={busy} onClick={() => persist(null, null)}>
              Remove
            </Button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5 press" disabled={busy} onClick={capture}>
            <MapPin className="size-3.5" aria-hidden />
            {phase === 'locating' ? 'Finding you…' : phase === 'saving' ? 'Saving…' : 'Add my shop location'}
          </Button>
        )}
      </div>
      {locError ? (
        <p
          role="status"
          className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>We could not get your location. You can try again later. Your Area / town still helps buyers find you.</span>
        </p>
      ) : null}
    </div>
  )
}

// The "verify my shop" moment, told honestly: a shop is complete when its
// photo, story, place, hours and WhatsApp are all filled in. The checklist
// updates live as the seller types - ticks appear before they even save.
function ShopChecklist({ form }: { form: ProfileFormState }) {
  const items: { key: string; label: string; done: boolean }[] = [
    { key: 'photo', label: 'Shop photo', done: form.photoUrl.trim() !== '' },
    { key: 'description', label: 'About the shop', done: form.description.trim() !== '' },
    { key: 'area', label: 'Location area', done: form.area.trim() !== '' },
    { key: 'hours', label: 'Opening hours', done: form.hours.trim() !== '' },
    { key: 'whatsapp', label: 'WhatsApp number', done: form.whatsapp.trim() !== '' },
  ]
  const remaining = items.filter((item) => !item.done)

  // Completed details disappear immediately as the seller fills them in.
  // Once every detail is present, remove the checklist panel entirely.
  if (remaining.length === 0) return null

  return (
    <div className="rounded-lg border bg-secondary/30 p-3.5" aria-label="Optional shop improvements">
      <p className="text-sm font-semibold">Optional shop improvements</p>
      <p className="mt-1 text-xs text-muted-foreground">These details help customers recognise your shop. They do not block publishing.</p>
      <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {remaining.map((item) => (
          <li key={item.key} className="flex items-center gap-1.5 text-muted-foreground">
            <Circle className="size-4 shrink-0 text-muted-foreground/50" aria-hidden />
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

