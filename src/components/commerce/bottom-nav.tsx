'use client'

import { Bookmark, Compass, Bell, LayoutDashboard, MessageSquare, Package, Plus, Store } from 'lucide-react'
import { useAppStore, type ViewName } from '@/lib/store'
import { isMerchantWorkspaceView } from '@/components/commerce/app-sidebar'
import { useSession } from '@/hooks/use-session'
import { cn } from '@/lib/utils'

interface NavItem {
  name: ViewName
  label: string
  icon: React.ReactNode
  destinationId?: string
}

export function BottomNav() {
  const { view, navigate } = useAppStore()
  const { user } = useSession()
  const workspace = isMerchantWorkspaceView(view.name, view.id)

  const publicItems: NavItem[] = [
    { name: 'browse', label: 'Explore', icon: <Compass aria-hidden /> },
    { name: 'saved', label: 'Saved', icon: <Bookmark aria-hidden /> },
    { name: 'publish', label: 'Post', icon: <Plus aria-hidden /> },
    { name: 'business', label: 'My Business', icon: <Store aria-hidden /> },
    { name: user ? 'messages' : 'notifications', label: user ? 'Messages' : 'Alerts', icon: user ? <MessageSquare aria-hidden /> : <Bell aria-hidden /> },
  ]

  const workspaceItems: NavItem[] = [
    { name: 'business', label: 'Overview', icon: <LayoutDashboard aria-hidden /> },
    { name: 'my-listings', label: 'Products', icon: <Package aria-hidden /> },
    { name: 'add', label: 'Add', icon: <Plus aria-hidden /> },
    { name: 'messages', label: 'Messages', icon: <MessageSquare aria-hidden />, destinationId: 'merchant' },
  ]

  const items = workspace ? workspaceItems : publicItems

  function isActive(item: NavItem): boolean {
    if (item.name === 'browse' && (['browse', 'listing', 'shop', 'retailer-programme'].includes(view.name) || (view.name === 'partnerships' && view.id === 'discover'))) return true
    if (item.name === 'my-listings' && view.name === 'edit') return true
    return view.name === item.name
  }

  return (
    <nav
      aria-label={workspace ? 'Business workspace navigation' : 'Marketplace navigation'}
      className="mudaala-glass-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className={cn('mx-auto grid max-w-xl', workspace ? 'grid-cols-4' : 'grid-cols-5')}>
        {items.map((item) => {
          const active = isActive(item)
          const isAdd = item.name === 'publish' || item.name === 'add'
          return (
            <button
              key={item.name}
              type="button"
              onClick={() => navigate({ name: item.name, ...(item.destinationId ? { id: item.destinationId } : {}) })}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                active ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {isAdd ? (
                <span className="mudaala-money-cta flex size-9 items-center justify-center rounded-xl">
                  <Plus className="size-5" aria-hidden />
                </span>
              ) : (
                <span className={cn('[&_svg]:size-[19px]', active && 'text-primary')}>
                  {item.icon}
                </span>
              )}
              <span className={cn('max-w-full truncate', isAdd && 'font-semibold')}>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
