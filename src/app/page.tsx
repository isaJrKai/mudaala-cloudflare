'use client'

import { Providers, CurrentView, HashSync } from '@/components/commerce/providers'
import { AppHeader } from '@/components/commerce/app-header'
import { AppSidebar, isMerchantWorkspaceView } from '@/components/commerce/app-sidebar'
import { BottomNav } from '@/components/commerce/bottom-nav'
import { AuthDialog } from '@/components/commerce/auth-dialog'
import { ShopSetupDialog } from '@/components/commerce/shop-setup-dialog'
import { SellingNowPresence } from '@/components/commerce/selling-now-presence'
import { SiteFooter } from '@/components/commerce/site-footer'
import { RailShell } from '@/components/commerce/cart-dock'
import { useAppStore } from '@/lib/store'
import { useEffect } from 'react'
import { useSession } from '@/hooks/use-session'
import { apiFetch } from '@/lib/client'
import {
  clearLovedScope,
  discardLegacyLovedStorage,
  lovedScopeForUser,
  mergeLovedIds,
} from '@/lib/loved'

function CommerceFrame() {
  const { view } = useAppStore()
  const { user, isLoading: sessionLoading } = useSession()
  const userId = user?.id
  // The old v1 browser key mixed guest and account saves and cannot be
  // safely attributed. Restore account saves from the server instead.
  useEffect(() => {
    if (sessionLoading) return
    discardLegacyLovedStorage()
    if (!userId) return

    let cancelled = false
    const accountScope = lovedScopeForUser(userId)

    async function syncShortlist() {
      try {
        const result = await apiFetch<{ products: Array<{ listingId: string }> }>('/api/saved-products')
        if (!cancelled) mergeLovedIds(result.products.map((item) => item.listingId), accountScope)
      } catch {
        // Account saves remain private and restore when the API is available.
      }
    }

    void syncShortlist()
    return () => {
      cancelled = true
      clearLovedScope(accountScope)
    }
  }, [sessionLoading, userId])
  const workspace = isMerchantWorkspaceView(view.name, view.id)

  return (
    <>
      <AppSidebar />
      <AppHeader />
      <SellingNowPresence />
      <RailShell workspace={workspace}>
        <main
          className={[
            'mx-auto w-full flex-1 mudaala-shell-gutter pb-32 pt-5 sm:pt-7 lg:pb-10',
            workspace ? 'max-w-6xl' : 'max-w-7xl',
          ].join(' ')}
        >
          <CurrentView />
        </main>
        <SiteFooter padded />
      </RailShell>
      <BottomNav />
      <AuthDialog />
      <ShopSetupDialog />
    </>
  )
}

export default function Home() {
  return (
    <Providers>
      <HashSync />
      <CommerceFrame />
    </Providers>
  )
}
