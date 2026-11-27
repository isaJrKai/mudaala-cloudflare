'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import Image from 'next/image'
import Script from 'next/script'
import { ArrowUpRight, BarChart3, Box, Check, ChevronRight, CircleAlert, Clipboard, Eye, Home, MessageCircle, Plus, QrCode, RefreshCw, Settings, Share2, Store, Tag } from 'lucide-react'
import QRCode from 'react-qr-code'
import { TelegramIcon } from '@/components/ui/telegram-icon'
import { CATEGORIES, COUNTIES } from '@/lib/constants'

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string
        initDataUnsafe?: { user?: { first_name?: string; last_name?: string } }
        ready?: () => void
        expand?: () => void
        HapticFeedback?: { notificationOccurred?: (kind: 'success' | 'error') => void }
      }
    }
  }
}

type User = { id: string; name: string; phone: string }
type Profile = {
  businessName?: string | null
  area?: string | null
  county?: string | null
  shopCode?: string | null
  phone?: string | null
  whatsapp?: string | null
  description?: string | null
} | null
type Listing = { id: string; title: string; status: string; price: number | null; currency: string; viewCount: number; photos?: string[] }
type Analytics = {
  listingViews?: number
  listingCount?: number
  engagement?: { views?: number; callClicks?: number; whatsappClicks?: number; shareClicks?: number; topListings?: Array<{ listingId: string; title: string; views: number }> }
  shopEngagement?: { views?: number; callClicks?: number; whatsappClicks?: number; shareClicks?: number }
  sales?: Array<{ currency: string; completedSales: number; recordedRevenue: number; estimatedGrossProfit: number | null }>
}

type Tab = 'home' | 'products' | 'insights' | 'shop'

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      signal: controller.signal,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.')
    return data as T
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new Error('The connection took too long. Check your internet connection and try again.')
    }
    throw cause
  } finally {
    window.clearTimeout(timeout)
  }
}

function go(path: string) {
  window.location.href = path
}

function Metric({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className="rounded-2xl border border-border bg-card p-4">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
    {detail ? <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{detail}</p> : null}
  </div>
}

export function TelegramMerchantMiniApp() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [onboarding, setOnboarding] = useState(false)
  const [onboardingStep, setOnboardingStep] = useState<'account' | 'shop'>('account')
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register')
  const [registering, setRegistering] = useState(false)
  const [registerError, setRegisterError] = useState('')
  const [registerName, setRegisterName] = useState('')
  const [registerPhone, setRegisterPhone] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [shopNameInput, setShopNameInput] = useState('')
  const [shopCategory, setShopCategory] = useState('')
  const [shopCounty, setShopCounty] = useState('')
  const [shopArea, setShopArea] = useState('')
  const [creatingShop, setCreatingShop] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<Tab>('home')
  const [copied, setCopied] = useState(false)
  const initPollRef = useRef<number | null>(null)

  // Browser visitors should reach Mudaala sign-in immediately. Only Telegram
  // WebViews need the Telegram SDK and signed initData handshake.
  const [isTelegramWebView, setIsTelegramWebView] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const telegram = /Telegram/i.test(window.navigator.userAgent) || Boolean(window.Telegram?.WebApp)
      setIsTelegramWebView(telegram)
      if (!telegram) {
        setOnboarding(true)
        setOnboardingStep('account')
        setLoading(false)
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  // Never leave Telegram merchants on an endless skeleton if its bridge stalls.
  useEffect(() => {
    if (!loading || !isTelegramWebView) return
    const timeout = window.setTimeout(() => {
      setError('Mudaala could not finish opening your shop. Check your connection, then try again.')
      setLoading(false)
    }, 20000)
    return () => window.clearTimeout(timeout)
  }, [loading, isTelegramWebView])

  useEffect(() => () => {
    if (initPollRef.current !== null) window.clearInterval(initPollRef.current)
  }, [])

  async function loadShop(authenticatedUser?: User) {
    setRefreshing(true)
    try {
      const [profileData, listingData, analyticsData] = await Promise.all([
        requestJson<{ profile: Profile }>('/api/profile'),
        requestJson<{ listings: Listing[] }>('/api/my/listings'),
        requestJson<Analytics>('/api/my/business-analytics?period=30d').catch(() => null),
      ])
      setProfile(profileData.profile)
      setListings(listingData.listings)
      setAnalytics(analyticsData)
      if (!profileData.profile) {
        setOnboarding(true)
        setOnboardingStep('shop')
        setShopNameInput((current) => current || (authenticatedUser ?? user)?.name || '')
        setRegisterPhone((current) => current || (authenticatedUser ?? user)?.phone || '')
      } else {
        setOnboarding(false)
      }
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your shop.')
    } finally {
      setRefreshing(false)
      setLoading(false)
    }
  }

  async function authenticate(initData: string) {
    if (!initData) {
      setError('Open Mudaala from the Telegram bot menu. Telegram sign-in data was not provided.')
      setLoading(false)
      return
    }
    try {
      const session = await requestJson<{ user: User }>('/api/telegram/mini-app/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData }),
      })
      setUser(session.user)
      await loadShop(session.user)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Telegram sign-in failed.'
      if (message.toLowerCase().includes('not linked')) {
        setOnboarding(true)
        setLoading(false)
        const tgUser = window.Telegram?.WebApp?.initDataUnsafe?.user
        setRegisterName([tgUser?.first_name, tgUser?.last_name].filter(Boolean).join(' '))
      } else {
        setError(message)
        setLoading(false)
      }
    }
  }

  function initializeTelegram() {
    const webApp = window.Telegram?.WebApp
    webApp?.ready?.()
    webApp?.expand?.()

    // Telegram can expose its WebApp bridge just after the SDK script's onReady
    // callback. Wait briefly for initData instead of failing on the first empty read.
    if (initPollRef.current !== null) window.clearInterval(initPollRef.current)
    const startedAt = Date.now()
    initPollRef.current = window.setInterval(() => {
      const currentWebApp = window.Telegram?.WebApp
      currentWebApp?.ready?.()
      currentWebApp?.expand?.()
      const initData = currentWebApp?.initData?.trim()
      if (initData) {
        if (initPollRef.current !== null) window.clearInterval(initPollRef.current)
        initPollRef.current = null
        void authenticate(initData)
      } else if (Date.now() - startedAt >= 12000) {
        if (initPollRef.current !== null) window.clearInterval(initPollRef.current)
        initPollRef.current = null
        setOnboarding(true)
        setOnboardingStep('account')
        setLoading(false)
      }
    }, 200)
  }

  function retryMiniApp() {
    setError('')
    setLoading(true)
    initializeTelegram()
  }

  async function registerInsideTelegram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRegistering(true)
    setRegisterError('')
    try {
      const initData = window.Telegram?.WebApp?.initData
      const registration = await requestJson<{ user: User }>('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: registerName, phone: registerPhone, country: 'UG', password: registerPassword, acceptTerms }),
      })
      if (initData) {
        await requestJson('/api/telegram/mini-app/link', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ initData }),
        })
      }
      setUser(registration.user)
      setShopNameInput((current) => current || registerName.trim())
      setRegisterPhone(registration.user.phone)
      setOnboarding(true)
      setOnboardingStep('shop')
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')
    } catch (cause) {
      setRegisterError(cause instanceof Error ? cause.message : 'We could not finish setting up your account.')
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error')
    } finally {
      setRegistering(false)
    }
  }

  async function signInInsideTelegram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRegistering(true)
    setRegisterError('')
    try {
      const initData = window.Telegram?.WebApp?.initData
      const session = await requestJson<{ user: User }>('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: registerPhone, password: registerPassword }),
      })
      if (initData) {
        await requestJson('/api/telegram/mini-app/link', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ initData }),
        })
      }
      setUser(session.user)
      setOnboarding(false)
      setLoading(true)
      if (initData) await authenticate(initData)
      else await loadShop(session.user)
    } catch (cause) {
      setRegisterError(cause instanceof Error ? cause.message : 'We could not sign you in.')
    } finally {
      setRegistering(false)
    }
  }

  async function createShopProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user) return
    setCreatingShop(true)
    setRegisterError('')
    try {
      const saved = await requestJson<{ profile: NonNullable<Profile> }>('/api/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          businessName: shopNameInput.trim(),
          photoUrl: null,
          coverPhotoUrl: null,
          websiteUrl: null,
          category: shopCategory || null,
          description: null,
          county: shopCounty || null,
          area: shopArea.trim() || null,
          phone: user.phone,
          whatsapp: null,
          hours: null,
          momoMerchantCode: null,
          momoNetwork: null,
          momoMerchantName: null,
        }),
      })
      setProfile(saved.profile)
      setOnboarding(false)
      setLoading(true)
      setTab('home')
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')
      await loadShop(user)
    } catch (cause) {
      setRegisterError(cause instanceof Error ? cause.message : 'We could not create your shop yet. Please check the details and try again.')
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error')
    } finally {
      setCreatingShop(false)
    }
  }

  const activeCount = listings.filter((item) => item.status === 'ACTIVE').length
  const otherCount = listings.filter((item) => !['ACTIVE', 'ARCHIVED', 'HIDDEN'].includes(item.status)).length
  const shopName = profile?.businessName?.trim() || user?.name || 'Your shop'
  const publicShopUrl = user ? 'https://mudaala.store/#/shop/' + encodeURIComponent(user.id) : ''
  const recentListings = useMemo(() => listings.slice(0, 6), [listings])
  const contactClicks = (analytics?.engagement?.callClicks ?? 0) + (analytics?.engagement?.whatsappClicks ?? 0)

  async function copyShopLink(): Promise<boolean> {
    if (!publicShopUrl) return false
    try {
      await navigator.clipboard.writeText(publicShopUrl)
      setCopied(true)
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')
      window.setTimeout(() => setCopied(false), 1800)
      return true
    } catch {
      setError('Could not copy the shop link on this device.')
      return false
    }
  }

  async function shareShop() {
    if (!publicShopUrl) return
    if (typeof navigator.share !== 'function') {
      await copyShopLink()
      return
    }
    try {
      await navigator.share({
        title: shopName + ' on Mudaala',
        text: 'Find ' + shopName + ' on Mudaala. Buy and sell near you.',
        url: publicShopUrl,
      })
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success')
    } catch (cause) {
      // Closing the native share sheet is not an app failure.
      if (cause instanceof Error && cause.name === 'AbortError') return
      await copyShopLink()
    }
  }

  return (
    <>
      {isTelegramWebView ? <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onReady={initializeTelegram}
        onError={() => {
          setOnboarding(true)
          setOnboardingStep('account')
          setLoading(false)
        }}
      /> : null}
      <main className="min-h-dvh bg-background px-4 pb-28 pt-[max(18px,env(safe-area-inset-top))] text-foreground">
        <div className="mx-auto max-w-xl space-y-5">
          <header className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex min-w-0 items-center"><Image src="/logo.svg" alt="Mudaala" width={142} height={44} priority className="h-9 w-auto object-contain" /></span>
              <div><p className="text-sm font-semibold">Your Mudaala shop</p><p className="text-[10px] text-muted-foreground">Buy and sell near you</p></div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => go('/#/browse')} className="flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-primary">Browse <ArrowUpRight className="size-3.5" /></button>
              {!loading && !onboarding && !error ? <button type="button" onClick={() => void loadShop()} disabled={refreshing} aria-label="Refresh shop" className="flex size-10 items-center justify-center rounded-full border border-border bg-card text-primary disabled:opacity-50"><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} /></button> : null}
            </div>
          </header>

          {loading ? <section className="space-y-3 rounded-[26px] border border-border bg-card p-5" aria-busy="true"><div className="h-3 w-24 animate-pulse rounded bg-muted" /><div className="h-7 w-48 animate-pulse rounded bg-muted" /><div className="grid grid-cols-2 gap-3 pt-2"><div className="h-24 animate-pulse rounded-2xl bg-secondary" /><div className="h-24 animate-pulse rounded-2xl bg-secondary" /></div></section> : onboarding ? (
            onboardingStep === 'shop' && user ? (
              <section className="rounded-[26px] border border-border bg-card p-5">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-mango">Step 2 · Your shop identity</p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight">Give your shop a name</h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">This creates your Mudaala shop and permanent MU-CODE. Customers can discover your products and contact you directly by phone or WhatsApp, or visit your shop. You can add photos and more details later.</p>
                <form onSubmit={createShopProfile} className="mt-5 space-y-3">
                  <label className="block text-xs font-semibold text-primary">Shop name
                    <input required minLength={2} maxLength={80} autoComplete="organization" value={shopNameInput} onChange={(event) => setShopNameInput(event.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" />
                  </label>
                  <label className="block text-xs font-semibold text-primary">What do you sell? <span className="font-normal text-muted-foreground">(optional)</span>
                    <select value={shopCategory} onChange={(event) => setShopCategory(event.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary">
                      <option value="">Choose a trade later</option>
                      {CATEGORIES.map((category) => <option key={category.key} value={category.key}>{category.label}</option>)}
                    </select>
                  </label>
                  <div className="rounded-2xl bg-secondary p-3">
                    <p className="text-xs font-semibold text-primary">Where can customers find you?</p>
                    <p className="mt-1 text-[11px] leading-5 text-muted-foreground">Location is optional. Add your district and area to help nearby customers recognise your shop.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-primary">District <span className="font-normal text-muted-foreground">(optional)</span>
                        <select value={shopCounty} onChange={(event) => setShopCounty(event.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary">
                          <option value="">Choose later</option>
                          {[...COUNTIES].sort((a, b) => a.localeCompare(b)).map((county) => <option key={county} value={county}>{county}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs font-semibold text-primary">Area or town <span className="font-normal text-muted-foreground">(optional)</span>
                        <input maxLength={80} value={shopArea} onChange={(event) => setShopArea(event.target.value)} placeholder="e.g. Ntinda" className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary" />
                      </label>
                    </div>
                  </div>
                  {registerError ? <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{registerError}</p> : null}
                  <button type="submit" disabled={creatingShop || shopNameInput.trim().length < 2} className="flex h-12 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{creatingShop ? 'Creating your shop…' : 'Create my shop'}</button>
                </form>
                <p className="mt-4 text-center text-xs text-muted-foreground">Shopping instead? <button type="button" onClick={() => go('/#/browse')} className="font-semibold text-primary underline">Browse Mudaala without an account</button></p>
              </section>
            ) : (
            <section className="rounded-[26px] border border-border bg-card p-5">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-mango">Start selling with Mudaala</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight">{authMode === 'register' ? 'Create your merchant account' : 'Sign in to Mudaala'}</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{authMode === 'register' ? 'Set up your Mudaala account here in Telegram. You will create your shop next, using the same Mudaala account and catalogue.' : 'Sign in with your existing Mudaala phone number and password. We will connect this Telegram account to your shop.'}</p>
              {authMode === 'register' ? <form onSubmit={registerInsideTelegram} className="mt-5 space-y-3">
                <label className="block text-xs font-semibold text-primary">Your name<input required minLength={2} maxLength={80} autoComplete="name" value={registerName} onChange={(e) => setRegisterName(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" /></label>
                <label className="block text-xs font-semibold text-primary">Ugandan phone number<input required type="tel" autoComplete="tel" placeholder="07XX XXX XXX" value={registerPhone} onChange={(e) => setRegisterPhone(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" /></label>
                <label className="block text-xs font-semibold text-primary">Create a password<input required type="password" minLength={8} maxLength={100} autoComplete="new-password" value={registerPassword} onChange={(e) => setRegisterPassword(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" /><span className="mt-1 block font-normal text-muted-foreground">At least 8 characters. Keep it private.</span></label>
                <label className="flex items-start gap-2.5 rounded-xl bg-secondary p-3 text-xs leading-5 text-muted-foreground"><input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} required className="mt-1 size-4 accent-primary" /><span>I confirm that I am 18 or older and accept Mudaala's <a className="font-semibold underline" href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a className="font-semibold underline" href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>
                {registerError ? <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{registerError}</p> : null}
                <button disabled={registering || !acceptTerms} className="flex h-12 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{registering ? 'Creating your account…' : 'Create my Mudaala account'}</button>
              </form> : <form onSubmit={signInInsideTelegram} className="mt-5 space-y-3">
                <label className="block text-xs font-semibold text-primary">Ugandan phone number<input required type="tel" autoComplete="tel" placeholder="07XX XXX XXX" value={registerPhone} onChange={(e) => setRegisterPhone(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" /></label>
                <label className="block text-xs font-semibold text-primary">Password<input required type="password" autoComplete="current-password" value={registerPassword} onChange={(e) => setRegisterPassword(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" /></label>
                {registerError ? <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{registerError}</p> : null}
                <button disabled={registering} className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{registering ? 'Signing in…' : <><TelegramIcon className="size-4" /> Sign in and connect Telegram</>}</button>
              </form>}
              <p className="mt-4 text-center text-xs text-muted-foreground">{authMode === 'register' ? 'Already have a Mudaala account?' : 'New to Mudaala?'} <button type="button" onClick={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setRegisterError('') }} className="font-semibold text-primary underline">{authMode === 'register' ? 'Sign in here' : 'Create an account'}</button></p>
              <div className="mt-4 border-t border-border pt-4">
                <button type="button" onClick={() => go('/#/browse')} className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold text-primary">Browse Mudaala without an account <ArrowUpRight className="size-4" /></button>
                <p className="mt-2 text-center text-[11px] leading-5 text-muted-foreground">Anyone can discover products and shops. A Mudaala account is only needed to sell and manage your shop.</p>
              </div>
            </section>
            )
          ) : error ? (
            <section className="rounded-[26px] border border-border bg-card p-5">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-accent text-accent-foreground"><CircleAlert className="size-5" /></span>
              <h1 className="mt-3 text-lg font-semibold">We couldn't open your shop</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{error}</p>
              <button type="button" onClick={retryMiniApp} className="mt-4 h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button>
            </section>
          ) : (
            <>
              <section className="overflow-hidden rounded-[26px] bg-primary p-5 text-primary-foreground">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-xs font-medium text-primary-foreground/65">Buy and sell near you</p><h1 className="mt-1 text-[26px] font-semibold tracking-tight">{shopName}</h1><p className="mt-1 text-xs text-primary-foreground/65">{[profile?.area, profile?.county].filter(Boolean).join(', ') || 'Add your shop location'}</p></div>
                  <span className="rounded-full border border-primary-foreground/20 px-3 py-1 text-[10px] font-semibold tracking-wide text-mango">YOUR SHOP</span>
                </div>
                <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/15 pt-4">
                  <div><p className="text-[10px] uppercase tracking-[0.15em] text-primary-foreground/60">MU-CODE</p><p className="mt-1 text-lg font-semibold tracking-[0.12em]">{profile?.shopCode || 'Set up your shop'}</p></div>
                  <button type="button" onClick={() => go('/#/account')} className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-xs font-bold text-accent-foreground">Shop details <ArrowUpRight className="size-4" /></button>
                </div>
              </section>

              {tab === 'home' ? <>
                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold">From your shop to a customer</h2>
                      <p className="mt-1 text-xs text-muted-foreground">One shop identity. One catalogue. More ways to be found.</p>
                    </div>
                    <Store className="size-5 shrink-0 text-primary" aria-hidden />
                  </div>
                  <div className="mt-4 grid grid-cols-4 gap-2">
                    {([
                      { number: '01', label: 'Identity' },
                      { number: '02', label: 'Products' },
                      { number: '03', label: 'Share' },
                      { number: '04', label: 'Connect' },
                    ] as const).map((step) => (
                      <div key={step.number} className="min-w-0">
                        <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-primary">{step.number}</span>
                        <p className="mt-2 text-[11px] font-semibold">{step.label}</p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-muted-foreground">Customers can discover your products, then call, WhatsApp or visit. They do not need a Mudaala account to browse.</p>
                </section>
                <section className="grid grid-cols-2 gap-3">
                  <Metric label="Active products" value={activeCount} detail={`${otherCount} other listings`} />
                  <Metric label="Recorded views" value={(analytics?.listingViews ?? listings.reduce((sum, item) => sum + (item.viewCount || 0), 0)).toLocaleString()} detail="Across your listings" />
                  <Metric label="Customer contact taps" value={contactClicks.toLocaleString()} detail="Last 30 days · call and WhatsApp taps" />
                  <Metric label="Shop visits" value={(analytics?.shopEngagement?.views ?? 0).toLocaleString()} detail="Last 30 days · recorded visits" />
                </section>
                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Run your shop</h2><p className="mt-1 text-xs text-muted-foreground">The everyday tools for your business</p></div><Store className="size-5 text-muted-foreground" /></div>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => go('/#/publish')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground"><Plus className="size-4" /> Add product</button>
                    <button type="button" onClick={() => setTab('products')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary">Manage products <ChevronRight className="size-4" /></button>
                    <button type="button" onClick={() => setTab('shop')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary"><Share2 className="size-4" /> Share shop</button>
                    <button type="button" onClick={() => go('/#/enquiries')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary"><MessageCircle className="size-4" /> Customer enquiries</button>
                  </div>
                </section>
                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Recently updated</h2><p className="mt-1 text-xs text-muted-foreground">Your latest products</p></div><button type="button" onClick={() => setTab('products')} className="text-xs font-semibold text-primary">All products</button></div>
                  {recentListings.length ? <div className="mt-3 divide-y divide-border">{recentListings.slice(0, 4).map((item) => <button type="button" key={item.id} onClick={() => go('/#/edit/' + encodeURIComponent(item.id))} className="flex w-full items-center justify-between gap-3 py-3 text-left"><span className="flex min-w-0 items-center gap-3">{item.photos?.[0] ? <Image src={item.photos[0]} alt="" width={48} height={48} unoptimized className="size-12 shrink-0 rounded-xl object-cover" /> : <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary"><Box className="size-5 text-muted-foreground" /></span>}<span className="min-w-0"><span className="block truncate text-sm font-medium">{item.title}</span><span className="mt-1 block text-[11px] text-muted-foreground">{item.status === 'ACTIVE' ? 'Live on Mudaala' : item.status.toLowerCase()}</span></span></span><span className="shrink-0 text-xs font-semibold">{item.price == null ? 'Ask seller' : `${item.currency} ${item.price.toLocaleString('en-UG')}`}<ChevronRight className="ml-1 inline size-3" /></span></button>)}</div> : <div className="py-7 text-center"><Box className="mx-auto size-7 text-muted-foreground" /><p className="mt-2 text-sm font-semibold">Your catalogue starts here</p><p className="mt-1 text-xs text-muted-foreground">Add your first product to make your shop discoverable.</p><button type="button" onClick={() => go('/#/publish')} className="mt-3 rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground">Add first product</button></div>}
                </section>
              </> : null}

              {tab === 'products' ? <section className="rounded-2xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Your catalogue</h2><p className="mt-1 text-xs text-muted-foreground">{listings.length} total listings · {activeCount} active</p></div><button type="button" onClick={() => go('/#/publish')} className="flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground"><Plus className="size-4" /> Add</button></div>
                {listings.length ? <div className="mt-3 divide-y divide-border">{listings.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3">{item.photos?.[0] ? <Image src={item.photos[0]} alt="" width={52} height={52} unoptimized className="size-[52px] shrink-0 rounded-xl object-cover" /> : <span className="flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-secondary"><Box className="size-5 text-muted-foreground" /></span>}<div className="min-w-0"><p className="truncate text-sm font-semibold">{item.title}</p><p className="mt-1 text-[11px] text-muted-foreground">{item.status === 'ACTIVE' ? 'Live' : item.status.toLowerCase()} · {item.viewCount.toLocaleString()} views</p><p className="mt-1 text-xs font-semibold">{item.price == null ? 'Ask seller' : `${item.currency} ${item.price.toLocaleString('en-UG')}`}</p></div></div><button type="button" onClick={() => go('/#/edit/' + encodeURIComponent(item.id))} className="shrink-0 rounded-full border border-border px-3 py-2 text-xs font-semibold">Edit</button></div>)}</div> : <p className="py-10 text-center text-sm text-muted-foreground">No products yet. Add your first product.</p>}
              </section> : null}

              {tab === 'insights' ? <section className="space-y-3">
                <div className="rounded-2xl border border-border bg-card p-4"><div className="flex items-center gap-2"><BarChart3 className="size-5 text-primary" /><h2 className="text-lg font-semibold">Shop insights</h2></div><p className="mt-1 text-xs text-muted-foreground">Recorded activity from your Mudaala shop. These are interactions, not confirmed sales or unique people.</p></div>
                <div className="grid grid-cols-2 gap-3"><Metric label="Listing views" value={(analytics?.listingViews ?? 0).toLocaleString()} detail="All-time recorded views" /><Metric label="Shop visits" value={(analytics?.shopEngagement?.views ?? 0).toLocaleString()} detail="Last 30 days" /><Metric label="Call taps" value={(analytics?.engagement?.callClicks ?? 0).toLocaleString()} detail="Last 30 days" /><Metric label="WhatsApp taps" value={(analytics?.engagement?.whatsappClicks ?? 0).toLocaleString()} detail="Last 30 days" /><Metric label="Share taps" value={(analytics?.engagement?.shareClicks ?? 0).toLocaleString()} detail="Last 30 days" /><Metric label="Active products" value={activeCount} /></div>
                <div className="rounded-2xl border border-border bg-card p-4"><h3 className="text-sm font-semibold">Most viewed products · last 30 days</h3>{analytics?.engagement?.topListings?.length ? <div className="mt-3 divide-y divide-border">{analytics.engagement.topListings.map((item) => <div key={item.listingId} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span className="truncate">{item.title}</span><span className="shrink-0 font-semibold tabular-nums">{item.views.toLocaleString()} views</span></div>)}</div> : <p className="mt-3 text-xs text-muted-foreground">No recorded product-view activity for this period yet.</p>}</div>
                {analytics?.sales?.length ? <div className="rounded-2xl border border-border bg-card p-4"><h3 className="text-sm font-semibold">Seller-recorded sales</h3><p className="mt-1 text-xs text-muted-foreground">Only completed sales recorded by you. Not payment-processor verified.</p>{analytics.sales.map((sale) => <div key={sale.currency} className="mt-3 flex justify-between text-sm"><span>{sale.completedSales} completed sales</span><strong>{sale.currency} {sale.recordedRevenue.toLocaleString('en-UG')}</strong></div>)}</div> : null}
              </section> : null}

              {tab === 'shop' ? <section className="space-y-3">
                <div className="rounded-2xl border border-border bg-card p-4"><h2 className="text-lg font-semibold">Your shop identity</h2><p className="mt-1 text-xs text-muted-foreground">The information customers see when they discover your shop on Mudaala.</p><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-[11px] text-muted-foreground">Shop name</dt><dd className="mt-0.5 font-semibold">{profile?.businessName || 'Not set yet'}</dd></div><div><dt className="text-[11px] text-muted-foreground">MU-CODE</dt><dd className="mt-0.5 font-semibold">{profile?.shopCode || 'Not generated yet'}</dd></div><div><dt className="text-[11px] text-muted-foreground">Location</dt><dd className="mt-0.5 font-semibold">{[profile?.area, profile?.county].filter(Boolean).join(', ') || 'Not added yet'}</dd></div><div><dt className="text-[11px] text-muted-foreground">Business phone</dt><dd className="mt-0.5 font-semibold">{profile?.phone || 'Not added yet'}</dd></div><div><dt className="text-[11px] text-muted-foreground">WhatsApp</dt><dd className="mt-0.5 font-semibold">{profile?.whatsapp || 'Not added yet'}</dd></div></dl><button type="button" onClick={() => go('/#/account')} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground"><Settings className="size-4" /> Edit shop details</button></div>
                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <QrCode className="size-5 text-primary" aria-hidden />
                    <div><h3 className="text-sm font-semibold">Your shop QR</h3><p className="mt-0.5 text-xs text-muted-foreground">A direct way for customers to find you.</p></div>
                  </div>
                  <div className="mt-4 flex items-center gap-4 rounded-xl bg-secondary p-3">
                    <div className="shrink-0 rounded-lg bg-card p-2">
                      <QRCode value={publicShopUrl} size={116} role="img" aria-label={`QR code for ${shopName}'s Mudaala shop`} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Scan to open your shop</p>
                      <p className="mt-1 text-[11px] leading-5 text-muted-foreground">The same public shop customers see on Mudaala. No sign-in needed to browse.</p>
                      <p className="mt-2 text-xs font-bold tracking-wider text-primary">{profile?.shopCode || 'MU-CODE not set'}</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => void copyShopLink()} className="flex h-11 items-center justify-center gap-2 rounded-full border border-border text-xs font-semibold">{copied ? <Check className="size-4" /> : <Clipboard className="size-4" />}{copied ? 'Link copied' : 'Copy link'}</button>
                    <button type="button" onClick={() => void shareShop()} className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground"><Share2 className="size-4" /> Share shop</button>
                  </div>
                  <button type="button" onClick={() => go(publicShopUrl)} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold text-primary hover:bg-secondary">
                    View customer-facing shop <ArrowUpRight className="size-3.5" />
                  </button>
                </section>
              </section> : null}
            </>
          )}
        </div>
        {!loading && !onboarding && !error ? <nav aria-label="Merchant navigation" className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-sm"><div className="mx-auto grid max-w-xl grid-cols-4 gap-1">{([
          { id: 'home', label: 'Home', icon: Home },
          { id: 'products', label: 'Products', icon: Tag },
          { id: 'insights', label: 'Insights', icon: Eye },
          { id: 'shop', label: 'My shop', icon: Store },
        ] as const).map((item) => { const Icon = item.icon; const selected = tab === item.id; return <button key={item.id} type="button" aria-current={selected ? 'page' : undefined} onClick={() => setTab(item.id)} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${selected ? 'bg-secondary text-primary' : 'text-muted-foreground'}`}><Icon className="size-[18px]" />{item.label}</button> })}</div></nav> : null}
      </main>
    </>
  )
}
