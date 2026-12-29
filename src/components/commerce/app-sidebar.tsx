'use client'

import { ExternalLink, LifeBuoy, Plus } from 'lucide-react'
import { useAppStore, type ViewName } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { Button } from '@/components/ui/button'
import { MerchantWorkspaceLinks } from './merchant-workspace-navigation'

const WORKSPACE_VIEWS: ViewName[] = ['business', 'my-listings', 'edit', 'add', 'records', 'partnerships', 'mvps']

export function isMerchantWorkspaceView(name: ViewName, id?: string): boolean {
  if (name === 'notifications' && id === 'merchant') return true
  if (name === 'messages' && id === 'merchant') return true
  if (name === 'partnerships' && id === 'discover') return false
  return WORKSPACE_VIEWS.includes(name)
}

/**
 * The merchant rail shows every core business destination directly. Nothing
 * important is hidden behind a secondary More menu.
 */
export function AppSidebar() {
  const { view, navigate } = useAppStore()
  const { user } = useSession()

  if (!user || !isMerchantWorkspaceView(view.name, view.id)) return null

  return (
    <aside
      aria-label="Merchant workspace"
      className="mudaala-glass-sidebar fixed inset-y-16 left-0 z-30 hidden w-60 flex-col overflow-hidden border-r border-border/80 bg-card lg:flex"
    >
      <div className="shrink-0 border-b border-border/70 px-4 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Your workspace</p>
        <p className="mt-1 text-sm font-semibold text-foreground">Manage your business</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <MerchantWorkspaceLinks />
      </div>

      <div className="shrink-0 space-y-2 border-t border-border/70 p-3">
        <Button className="mudaala-money-cta h-11 w-full justify-start gap-2" onClick={() => navigate({ name: 'add' })}>
          <Plus className="size-4" aria-hidden />
          Add a product
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full justify-start gap-2"
          onClick={() => navigate({ name: 'shop', id: user.id })}
        >
          <ExternalLink className="size-4" aria-hidden />
          View public shop
        </Button>
        <a
          href="/contact"
          className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <LifeBuoy className="size-4" aria-hidden />
          Need help with your shop?
        </a>
      </div>
    </aside>
  )
}
