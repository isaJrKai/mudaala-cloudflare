'use client'

import { Fragment } from 'react'
import {
  Bell,
  ClipboardList,
  Handshake,
  Megaphone,
  MoreHorizontal,
  Settings,
  Store,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAppStore, type ViewName } from '@/lib/store'
import { cn } from '@/lib/utils'

const MENU_ITEMS: Array<{ name: ViewName; label: string; icon: React.ReactNode; group: 'work' | 'account' }> = [
  { name: 'records', label: 'Sales & stock', icon: <ClipboardList aria-hidden />, group: 'work' },
  { name: 'partnerships', label: 'Sell Wholesale', icon: <Handshake aria-hidden />, group: 'work' },
  { name: 'mvps', label: 'MVP programme', icon: <Megaphone aria-hidden />, group: 'work' },
  { name: 'notifications', label: 'Notifications', icon: <Bell aria-hidden />, group: 'work' },
  { name: 'account', label: 'Shop profile', icon: <Store aria-hidden />, group: 'account' },
  { name: 'settings', label: 'Settings', icon: <Settings aria-hidden />, group: 'account' },
]

/**
 * Exposes existing, lower-frequency destinations. It never owns their data
 * or duplicates their workflows.
 */
export function MerchantMoreMenu({
  variant,
  includeWholesale = true,
  includeNotifications = false,
  unreadNotifications = 0,
}: {
  variant: 'sidebar' | 'bottom'
  includeWholesale?: boolean
  includeNotifications?: boolean
  unreadNotifications?: number
}) {
  const { view, navigate } = useAppStore()
  const items = MENU_ITEMS.filter((item) =>
    (includeWholesale || item.name !== 'partnerships') &&
    (includeNotifications || item.name !== 'notifications'),
  )
  const active = items.some((item) => item.name === view.name || (item.name === 'partnerships' && view.name === 'retailer-programme'))

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unreadNotifications > 0 ? `More business destinations, ${unreadNotifications} unread notifications` : "More business destinations"}
          aria-current={active ? 'page' : undefined}
          className={cn(
            variant === 'bottom'
              ? 'relative flex min-h-[60px] w-full flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary'
              : 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
            active
              ? 'text-primary'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            variant === 'sidebar' && active && 'bg-primary/10',
          )}
        >
          <MoreHorizontal
            className={variant === 'bottom' ? 'size-[19px]' : 'size-[18px]'}
            aria-hidden
          />
          <span>More</span>
          {variant === 'bottom' && unreadNotifications > 0 ? (
            <span aria-hidden="true" className="absolute right-[20%] top-1.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold text-white">
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={variant === 'bottom' ? 'end' : 'start'}
        side={variant === 'bottom' ? 'top' : 'right'}
        sideOffset={8}
        className="w-56"
      >
        {items.map((item, index) => (
          <Fragment key={item.name}>
            {item.group === 'account' && items[index - 1]?.group !== 'account'
              ? <DropdownMenuSeparator />
              : null}
            <DropdownMenuItem
              onSelect={() => navigate({ name: item.name })}
              className={cn('min-h-10 cursor-pointer gap-2.5', view.name === item.name && 'font-semibold text-primary')}
              aria-current={view.name === item.name ? 'page' : undefined}
            >
              <span className="[&_svg]:size-4">{item.icon}</span>
              {item.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
