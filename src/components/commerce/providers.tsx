'use client'

import { lazy, Suspense, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ListingsBrowse } from './listings-browse'
import { useAppStore, hashToView, viewToHash } from '@/lib/store'

// Keep Browse as the eager entry point. Other screens are loaded only when
// navigation reaches them, so shoppers do not download seller/workspace UI
// (or the dashboard charting library) during the first marketplace render.
const HomeDashboard = lazy(() => import('./home-view').then((module) => ({ default: module.HomeDashboard })))
const ListingDetail = lazy(() => import('./listing-detail').then((module) => ({ default: module.ListingDetail })))
const RecentlyAddedView = lazy(() => import('./recently-added-view').then((module) => ({ default: module.RecentlyAddedView })))
const ShopView = lazy(() => import('./shop-view').then((module) => ({ default: module.ShopView })))
const MemberProfileView = lazy(() => import('./member-profile-view').then((module) => ({ default: module.MemberProfileView })))
const BasketView = lazy(() => import('./basket-view').then((module) => ({ default: module.BasketView })))
const PublishForm = lazy(() => import('./publish-form').then((module) => ({ default: module.PublishForm })))
const EditListingForm = lazy(() => import('./publish-form').then((module) => ({ default: module.EditListingForm })))
const MyListings = lazy(() => import('./my-listings').then((module) => ({ default: module.MyListings })))
const SavedSearches = lazy(() => import('./saved-searches').then((module) => ({ default: module.SavedSearches })))
const NotificationsView = lazy(() => import('./notifications-view').then((module) => ({ default: module.NotificationsView })))
const AccountView = lazy(() => import('./account-view').then((module) => ({ default: module.AccountView })))
const SettingsView = lazy(() => import('./settings-view').then((module) => ({ default: module.SettingsView })))
const EnquiriesView = lazy(() => import('./enquiries-view').then((module) => ({ default: module.EnquiriesView })))
const FollowingView = lazy(() => import('./shop-follow').then((module) => ({ default: module.FollowingView })))

// Business and programme screens were already split; keep those bundles isolated too.
const BusinessDashboard = lazy(() => import('./business-dashboard').then((module) => ({ default: module.BusinessDashboard })))
const BusinessRecordsPanel = lazy(() => import('./business-records-panel').then((module) => ({ default: module.BusinessRecordsPanel })))
const MvpsView = lazy(() => import('./mvps-view').then((module) => ({ default: module.MvpsView })))
const PartnershipsView = lazy(() => import('./partnerships-view').then((module) => ({ default: module.PartnershipsView })))
const RetailerProgrammeView = lazy(() => import('./retailer-programme-view').then((module) => ({ default: module.RetailerProgrammeView })))

function ViewLoading({ label = 'Loading...' }: { label?: string }) {
  return <div className="p-4 text-sm text-muted-foreground" role="status">{label}</div>
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 15_000,
        refetchOnWindowFocus: false,
      },
    },
  })
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient)
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

function CurrentViewContent() {
  const { view } = useAppStore()
  switch (view.name) {
    case 'home':
      return <Suspense fallback={<ViewLoading label="Loading your dashboard..." />}><HomeDashboard /></Suspense>
    case 'mvps':
      return <Suspense fallback={<div className="p-4 text-sm text-muted-foreground" role="status">Loading your MVP activity...</div>}><MvpsView /></Suspense>
    case 'partnerships':
      return <Suspense fallback={<div className="p-4 text-sm text-muted-foreground" role="status">Loading your partnerships...</div>}><PartnershipsView /></Suspense>
    case 'retailer-programme':
      return view.id ? <Suspense fallback={<div className="p-4 text-sm text-muted-foreground" role="status">Loading retailer programme...</div>}><RetailerProgrammeView programmeId={view.id} /></Suspense> : <ListingsBrowse />
    case 'business':
      return (
        <Suspense fallback={<div className="p-4 text-sm text-muted-foreground" role="status">Loading your business...</div>}>
          <BusinessDashboard />
        </Suspense>
      )
    case 'records':
      return <Suspense fallback={<ViewLoading label="Loading sales and stock..." />}><BusinessRecordsPanel /></Suspense>
    case 'recently-added':
      return <Suspense fallback={<ViewLoading label="Loading recently added products..." />}><RecentlyAddedView county={view.id} /></Suspense>
    case 'listing':
      return view.id ? <Suspense fallback={<ViewLoading label="Loading product..." />}><ListingDetail id={view.id} /></Suspense> : <ListingsBrowse />
    case 'shop':
      return view.id ? (
        <div className="w-full min-w-0 max-w-full space-y-4">
          <Suspense fallback={<ViewLoading label="Loading shop..." />}><ShopView key={view.id} id={view.id} /></Suspense>
        </div>
      ) : <ListingsBrowse />
    case 'member':
      return view.id ? <Suspense fallback={<ViewLoading label="Loading member profile..." />}><MemberProfileView key={view.id} id={view.id} /></Suspense> : <ListingsBrowse />
    case 'basket':
      return <Suspense fallback={<ViewLoading label="Loading basket..." />}><BasketView /></Suspense>
    case 'publish':
    case 'add':
      return <Suspense fallback={<ViewLoading label="Opening post form..." />}><PublishForm key={`${view.name}:${view.id ?? ''}`} /></Suspense>
    case 'edit':
      return view.id ? <Suspense fallback={<ViewLoading label="Loading editor..." />}><EditListingForm id={view.id} /></Suspense> : <Suspense fallback={<ViewLoading />}><MyListings /></Suspense>
    case 'my-listings':
      return <Suspense fallback={<ViewLoading label="Loading your products..." />}><MyListings /></Suspense>
    case 'saved':
      return <Suspense fallback={<ViewLoading label="Loading saved searches..." />}><SavedSearches /></Suspense>
    case 'notifications':
      return <Suspense fallback={<ViewLoading label="Loading notifications..." />}><NotificationsView /></Suspense>
    case 'account':
      return <Suspense fallback={<ViewLoading label="Loading account..." />}><AccountView /></Suspense>
    case 'settings':
      return <Suspense fallback={<ViewLoading label="Loading settings..." />}><SettingsView /></Suspense>
    case 'enquiries':
      return <Suspense fallback={<ViewLoading label="Loading conversations..." />}><EnquiriesView /></Suspense>
    case 'messages':
      return <Suspense fallback={<ViewLoading label="Loading messages..." />}><EnquiriesView shopperOnly /></Suspense>
    case 'following':
      return <Suspense fallback={<ViewLoading label="Loading followed shops..." />}><FollowingView /></Suspense>
    case 'browse':
    default:
      return <ListingsBrowse />
  }
}

// Hash sync keeps browser back/forward working with the client-side views,
// and initializes the view from the URL on load (deep links, reloads).
function HashSync() {
  const { view, navigate } = useAppStore()

  useEffect(() => {
    const initial = hashToView(window.location.hash)
    const current = useAppStore.getState().view
    if (initial.name !== current.name || initial.id !== current.id) {
      useAppStore.setState({ view: initial })
    }

    const onHashChange = () => {
      const hash = window.location.hash
      // In-page anchors (for example, #publish-details) are not app routes.
      // Only the #/ namespace belongs to the client-side view router.
      if (hash && !hash.startsWith('#/')) return
      const next = hashToView(hash)
      const state = useAppStore.getState().view
      if (next.name !== state.name || next.id !== state.id) {
        // Deferred by one task so navigate()'s own hash write settles before
        // we compare state again. setTimeout, NOT setImmediate - setImmediate
        // is Node-only and threw a ReferenceError on every external hash
        // change (opening a shared shop link while the app is already open,
        // browser back/forward), leaving the page stuck on the old view.
        setTimeout(() => navigate(next), 0)
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [navigate])

  // Keep the document hash in sync when navigation happens in-app.
  useEffect(() => {
    const target = viewToHash(view)
    if (window.location.hash !== target) {
      window.history.replaceState(null, '', target)
    }
  }, [view])

  return null
}

export { CurrentView, HashSync }


/**
 * The mango geometry is page-aware: a shared Fibonacci/circle language,
 * with different scale and placement for each view rather than one sticker
 * repeated over every screen. This wrapper is visual-only; routing and data
 * remain inside CurrentViewContent.
 */
function CurrentView() {
  const { view } = useAppStore()
  return (
    <div className={`mudaala-page mudaala-page--${view.name}`} data-mudaala-view={view.name}>
      <CurrentViewContent />
    </div>
  )
}
