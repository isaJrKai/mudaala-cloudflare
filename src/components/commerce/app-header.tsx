'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Settings, LogOut, User, BadgeCheck, Bell, LifeBuoy } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { isMerchantWorkspaceView } from '@/components/commerce/app-sidebar'
import { useSession, useSignOut } from '@/hooks/use-session'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { basketCount, basketUnits, basketFillLevel, useBasket } from '@/lib/basket'
import { copy } from '@/lib/copy'
import { apiGet, type NotificationT } from '@/lib/client'
import { BasketGlyph } from './basket-icon'
import { useBellShake } from '@/hooks/use-bell-shake'
import { MerchantNavigationDrawer } from './merchant-workspace-navigation'

export function AppHeader() {
  const { view, navigate, setAuthOpen } = useAppStore()
  const { user, isLoading: sessionLoading } = useSession()
  const signOut = useSignOut()
  const { toast } = useToast()
  const merchantWorkspace = isMerchantWorkspaceView(view.name, view.id)
  const headerRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const header = headerRef.current
    if (!header || typeof window === 'undefined') return
    let lastY = window.scrollY
    let scheduled = false
    let hidden = false
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const setHidden = (next: boolean) => {
      if (hidden === next) return
      hidden = next
      header.style.transform = next ? 'translateY(-110%)' : 'translateY(0)'
      document.documentElement.style.setProperty('--mudaala-header-offset', next ? '0px' : '4rem')
    }
    document.documentElement.style.setProperty('--mudaala-header-offset', '4rem')
    if (reducedMotion) return () => {
      document.documentElement.style.removeProperty('--mudaala-header-offset')
    }
    const onFocusIn = () => setHidden(false)
    const onScroll = () => {
      if (scheduled) return
      scheduled = true
      window.requestAnimationFrame(() => {
        const y = window.scrollY
        const mobile = window.matchMedia('(max-width: 767px)').matches
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName
        const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT'
        if (!merchantWorkspace && mobile && !typing && y > 140 && y > lastY + 4) setHidden(true)
        else if (y < lastY - 4 || y <= 80 || !mobile || merchantWorkspace || typing) setHidden(false)
        lastY = y
        scheduled = false
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('focusin', onFocusIn)
      header.style.transform = ''
      document.documentElement.style.removeProperty('--mudaala-header-offset')
    }
  }, [merchantWorkspace])

  // The top bar belongs to the marketplace on every screen. The merchant
  // workspace adds a focused navigation rail below this shared header.

  const basket = useBasket()
  const basketItems = basketCount(basket)
  const units = basketUnits(basket)
  const notificationsQuery = useQuery({
    queryKey: ['notifications', 'badge', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiGet<{ notifications: NotificationT[]; unreadCount: number }>('/api/notifications'),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
  const unread = user ? (notificationsQuery.data?.unreadCount ?? 0) : 0
  const bellRef = useBellShake(unread)
  const seenNotificationIdsRef = useRef<Set<string> | null>(null)
  const seenNotificationUserRef = useRef<string | null>(null)

  // When Mudaala is open, give a small in-app pop-up for a newly arrived
  // unread alert if this browser has not enabled OS-level Web Push. The first
  // fetch only seeds the IDs, so old alerts never replay as new on reload.
  useEffect(() => {
    const items = notificationsQuery.data?.notifications
    if (!items) return
    if (seenNotificationUserRef.current !== user?.id) {
      seenNotificationUserRef.current = user?.id ?? null
      seenNotificationIdsRef.current = new Set(items.map((item) => item.id))
      return
    }
    const seen = seenNotificationIdsRef.current
    if (seen === null) {
      seenNotificationIdsRef.current = new Set(items.map((item) => item.id))
      return
    }

    const fresh = items.filter((item) =>
      !seen.has(item.id) && !item.read && !item.archivedAt && !item.dismissedAt,
    )
    seenNotificationIdsRef.current = new Set(items.map((item) => item.id))
    if (fresh.length === 0 || document.visibilityState !== 'visible') return

    const latest = fresh[0]
    void (async () => {
      let hasDevicePush = false
      try {
        if ('Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
          const registration = await navigator.serviceWorker.getRegistration('/')
          hasDevicePush = Boolean(await registration?.pushManager.getSubscription())
        }
      } catch {
        // Fall back to the in-app toast when browser push state cannot be read.
      }
      if (hasDevicePush) return
      toast({
        title: fresh.length === 1 ? latest.title : `${fresh.length} new Mudaala updates`,
        description: latest.body,
      })
    })()
  }, [notificationsQuery.data, toast, user?.id])

  // Pop + badge bump fire only when the count GROWS during this visit -
  // never on first render (a page reload with a saved basket must not look
  // like an add). Both are WAAPI one-shots on DOM refs: external-system
  // mutations from an effect, no React state, no cascading render. Reduced
  // motion skips the pop and leaves the badge to simply appear.
  const iconRef = useRef<HTMLSpanElement>(null)
  const badgeRef = useRef<HTMLSpanElement>(null)
  const unitsRef = useRef<number | null>(null)
  useEffect(() => {
    if (unitsRef.current === null) {
      unitsRef.current = units
      return
    }
    const prev = unitsRef.current
    unitsRef.current = units
    if (units <= prev) return
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      iconRef.current?.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.14)', offset: 0.4 },
          { transform: 'scale(1)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      )
      badgeRef.current?.animate(
        [
          { transform: 'scale(0.9)', opacity: 0.4 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      )
    }
  }, [units])

  return (
    <header ref={headerRef} className="mudaala-glass-header sticky top-0 z-40 border-b border-border/80 bg-background pt-[env(safe-area-inset-top)] transition-transform duration-200 motion-reduce:transition-none">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 mudaala-shell-gutter sm:gap-4">
        {user && merchantWorkspace ? <MerchantNavigationDrawer /> : null}
        <button type="button" onClick={() => navigate({ name: 'browse' })} className="flex shrink-0 items-center gap-1.5" aria-label="Mudaala home">
          <img src="/logo.svg" alt="Mudaala" width="142" height="44" className="h-9 w-auto object-contain" />
        </button>

        {!merchantWorkspace ? (
          <nav aria-label="Main navigation" className="ml-5 hidden items-center gap-1 lg:flex">
            <button type="button" onClick={() => navigate({ name: "browse" })} aria-current={view.name === "browse" || view.name === "listing" || view.name === "shop" || (view.name === "partnerships" && view.id === "discover") || view.name === "retailer-programme" ? "page" : undefined} className={cn("rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary", view.name === "browse" || view.name === "listing" || view.name === "shop" || (view.name === "partnerships" && view.id === "discover") || view.name === "retailer-programme" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>Explore</button>
            <button type="button" onClick={() => navigate({ name: "saved" })} aria-current={view.name === "saved" ? "page" : undefined} className={cn("rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary", view.name === "saved" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>Saved</button>
            {user ? <button type="button" onClick={() => navigate({ name: "messages" })} aria-current={view.name === "messages" && !merchantWorkspace ? "page" : undefined} className={cn("rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary", view.name === "messages" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>Messages</button> : null}
            <button type="button" onClick={() => navigate({ name: "business" })} aria-current={view.name === "business" ? "page" : undefined} className={cn("rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary", view.name === "business" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>My Business</button>
            <Button size="sm" className="mudaala-money-cta ml-2 h-10 px-4" onClick={() => navigate({ name: "publish" })}>Post an ad</Button>
          </nav>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <span className="relative inline-flex shrink-0">
              <button
                type="button"
                onClick={() => navigate({ name: 'notifications', ...(merchantWorkspace ? { id: 'merchant' } : {}) })}
                aria-label={unread > 0 ? `Alerts, ${unread} unread` : 'Alerts'}
                aria-current={view.name === 'notifications' ? 'page' : undefined}
                className={cn(
                  'press inline-flex size-9 items-center justify-center rounded-lg lg:size-10',
                  view.name === 'notifications' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                )}
              >
                <span ref={bellRef} className="inline-flex" style={{ transformOrigin: '50% 18%' }}>
                  <Bell className="size-[18px]" aria-hidden />
                </span>
              </button>
              {unread > 0 ? (
                <span aria-hidden="true" className="pointer-events-none absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white ring-2 ring-background">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </span>
          ) : null}
          {user && (merchantWorkspace || view.name === 'account') ? (
            <Link
              href="/seller/showrooms"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-accent text-primary transition-colors hover:bg-primary/10"
              aria-label="Showroom"
              title="Showroom"
            >
              <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true" focusable="false">
                <rect x="3.5" y="3" width="17" height="7" rx="1.4" fill="#E9B824" />
                <rect x="3.5" y="12" width="7.5" height="9" rx="1.4" fill="#0B2E24" />
                <rect x="12.5" y="12" width="8" height="9" rx="1.4" fill="#F6F1E4" stroke="#0B2E24" strokeWidth="1.3" />
              </svg>
            </Link>
          ) : null}
          {/* The basket - buyer-side, always visible, signed in or not, and
              the way in to paying: the basket icon opens the basket, and the
              basket is where a seller gets paid. Green badge: items waiting,
              not an alarm like unread alerts. */}
          <span className="relative inline-flex shrink-0">
            <button
              type="button"
              onClick={() => navigate({ name: 'basket' })}
              aria-label={copy.basket.iconAria(basketItems)}
              aria-current={view.name === 'basket' ? 'page' : undefined}
              className={cn(
                'press inline-flex size-9 items-center justify-center rounded-md',
                view.name === 'basket' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <span ref={iconRef} className="inline-flex">
                <BasketGlyph fill={basketFillLevel(units)} />
              </span>
            </button>
            {basketItems > 0 ? (
              <span
                ref={badgeRef}
                aria-hidden="true"
                className="pointer-events-none absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
              >
                {basketItems > 9 ? '9+' : basketItems}
              </span>
            ) : null}
          </span>
          {sessionLoading ? (
            // Skeleton - never flash "Sign in" while the session is still
            // being checked; that fake-logged-out blink is what made refresh
            // feel like a logout.
            <span className="inline-flex h-8 w-24 items-center rounded-md bg-muted animate-pulse" aria-hidden />
          ) : user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                    {user.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden max-w-28 truncate lg:inline">{user.name}</span>
                  {user.isAdmin ? <BadgeCheck className="size-4 shrink-0 text-emerald-600" aria-label="Verified Mudaala administrator" /> : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="px-3 py-2 font-normal">
                  <span className="flex items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                      {user.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">{user.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{user.phone}</span>
                    </span>
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => navigate({ name: "account" })} className="text-xs text-primary">
                  <User className="size-4" aria-hidden /> Profile
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate({ name: 'settings' })}><Settings className="size-4" aria-hidden /> Settings</DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/contact">
                    <LifeBuoy className="size-4" aria-hidden /> Help & support
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() =>
                    signOut.mutate(undefined, {
                      onSuccess: () => toast({ title: 'Signed out' }),
                    })
                  }
                >
                  <LogOut className="size-4" aria-hidden /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button size="sm" onClick={() => setAuthOpen(true)}>
              Sign in
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
