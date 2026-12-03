'use client'

import { useState } from 'react'
import {
  ClipboardList,
  ExternalLink,
  Handshake,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  Plus,
  Settings,
  Store,
} from 'lucide-react'
import { useAppStore, type ViewName } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

const BUSINESS_DESTINATIONS: Array<{
  name: ViewName
  label: string
  icon: React.ReactNode
}> = [
  { name: 'business', label: 'Overview', icon: <LayoutDashboard aria-hidden /> },
  { name: 'my-listings', label: 'Products', icon: <Package aria-hidden /> },
  { name: 'enquiries', label: 'Conversations', icon: <MessageSquare aria-hidden /> },
  { name: 'records', label: 'Sales & stock', icon: <ClipboardList aria-hidden /> },
  { name: 'partnerships', label: 'Sell Wholesale', icon: <Handshake aria-hidden /> },
  { name: 'mvps', label: 'MVP programme', icon: <Megaphone aria-hidden /> },
]

const SHOP_DESTINATIONS: Array<{
  name: ViewName
  label: string
  icon: React.ReactNode
}> = [
  { name: 'account', label: 'Shop Profile', icon: <Store aria-hidden /> },
  { name: 'settings', label: 'Settings', icon: <Settings aria-hidden /> },
]

function isDestinationActive(name: ViewName, current: ViewName): boolean {
  if (name === 'my-listings') return current === 'my-listings' || current === 'edit'
  if (name === 'partnerships') return current === 'partnerships' || current === 'retailer-programme'
  return name === current
}

export function MerchantWorkspaceLinks({
  onNavigate,
}: {
  onNavigate?: () => void
}) {
  const { view, navigate } = useAppStore()

  function renderDestination(item: (typeof BUSINESS_DESTINATIONS)[number]) {
    const active = isDestinationActive(item.name, view.name)
    return (
      <button
        key={item.name}
        type="button"
        onClick={() => {
          navigate({ name: item.name })
          onNavigate?.()
        }}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          active
            ? 'bg-primary text-primary-foreground'
            : 'text-foreground/75 hover:bg-secondary hover:text-foreground',
        )}
      >
        <span className="[&_svg]:size-[18px]">{item.icon}</span>
        <span>{item.label}</span>
      </button>
    )
  }

  return (
    <nav aria-label="Business sections" className="space-y-5 px-3 py-4">
      <section aria-labelledby="merchant-business-links">
        <h2 id="merchant-business-links" className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Business
        </h2>
        <div className="space-y-1">
          {BUSINESS_DESTINATIONS.map(renderDestination)}
        </div>
      </section>
      <section aria-labelledby="merchant-shop-links">
        <h2 id="merchant-shop-links" className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Shop
        </h2>
        <div className="space-y-1">
          {SHOP_DESTINATIONS.map((item) => {
            const active = isDestinationActive(item.name, view.name)
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  navigate({ name: item.name })
                  onNavigate?.()
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-foreground/75 hover:bg-secondary hover:text-foreground',
                )}
              >
                <span className="[&_svg]:size-[18px]">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      </section>
    </nav>
  )
}

/**
 * On phones the four most-used actions remain in the bottom bar. This drawer
 * exposes every other merchant destination directly, without a nested More
 * menu or a second set of workflows.
 */
export function MerchantNavigationDrawer() {
  const [open, setOpen] = useState(false)
  const { user } = useSession()
  const { navigate } = useAppStore()

  if (!user) return null

  return (
    <div className="lg:hidden">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Open business navigation"
            className="size-9 shrink-0 text-muted-foreground"
          >
            <Menu className="size-[18px]" aria-hidden />
          </Button>
        </DialogTrigger>
        <DialogContent
          aria-describedby="merchant-navigation-description"
          className="fixed inset-y-0 left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-[min(86vw,20rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-y-0 border-l-0 p-0 pt-[env(safe-area-inset-top)]"
        >
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 py-5 pr-14 text-left">
            <DialogTitle className="text-base">Business navigation</DialogTitle>
            <DialogDescription id="merchant-navigation-description" className="text-xs">
              Every part of your shop, in one place.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <MerchantWorkspaceLinks onNavigate={() => setOpen(false)} />
          </div>
          <div className="shrink-0 space-y-2 border-t border-border/70 p-3">
            <Button
              className="mudaala-money-cta h-11 w-full justify-start gap-2"
              onClick={() => {
                navigate({ name: 'add' })
                setOpen(false)
              }}
            >
              <Plus className="size-4" aria-hidden />
              Add a product
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full justify-start gap-2"
              onClick={() => {
                navigate({ name: 'shop', id: user.id })
                setOpen(false)
              }}
            >
              <ExternalLink className="size-4" aria-hidden />
              View public shop
            </Button>
            <a
              href="/contact"
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              onClick={() => setOpen(false)}
            >
              <LifeBuoy className="size-4" aria-hidden />
              Need help with your shop?
            </a>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
