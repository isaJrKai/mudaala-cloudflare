'use client'

import { useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, ArrowLeft, Trash2, Archive, Clock3, ExternalLink, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { apiGet, apiPost, apiDelete, apiPatch } from '@/lib/client'
import type { NotificationT } from '@/lib/client'
import { timeAgo } from '@/lib/format'
import { useAppStore } from '@/lib/store'
import { useSession } from '@/hooks/use-session'
import { ListingListSkeleton } from './skeletons'
import { EmptyState } from './empty-state'
import { ErrorState } from './listings-browse'
import { cn } from '@/lib/utils'
import { copy } from '@/lib/copy'
import { PushNotificationControl } from './push-notification-control'
import { notificationActionPath } from '@/lib/notification-links'

type InboxTab = 'new' | 'action' | 'scheduled' | 'completed' | 'archived'
type LifecycleAction = 'read' | 'unsnooze' | 'archive' | 'restore' | 'dismiss' | 'complete' | 'snooze'

const tabs: { id: InboxTab; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'action', label: 'Action needed' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'completed', label: 'Completed' },
  { id: 'archived', label: 'Archived' },
]

function matchesNotificationTab(notification: NotificationT, tab: InboxTab, now: number): boolean {
  if (tab === 'archived') return Boolean(notification.archivedAt)
  if (notification.archivedAt || notification.dismissedAt) return false
  if (tab === 'completed') return Boolean(notification.completedAt)

  const reminderTime = notification.snoozedUntil
    ? new Date(notification.snoozedUntil).getTime()
    : 0
  const reminderIsPending = reminderTime > now
  if (tab === 'scheduled') return reminderIsPending
  if (notification.completedAt || reminderIsPending) return false
  if (tab === 'action') return Boolean(notification.actionUrl)
  return !notification.read
}


export function NotificationsView() {
  const { user, isLoading: sessionLoading } = useSession()
  const { navigate } = useAppStore()
  const queryClient = useQueryClient()
  const [confirmClear, setConfirmClear] = useState(false)
  const [tab, setTab] = useState<InboxTab>('new')
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  const { data, isLoading, isError, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['notifications', 'list', user?.id],
    enabled: Boolean(user),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => apiGet<{ notifications: NotificationT[]; unreadCount: number; nextCursor: string | null }>(
      pageParam ? `/api/notifications?cursor=${encodeURIComponent(pageParam)}` : '/api/notifications',
    ),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['notifications'] })
  const markRead = useMutation({
    mutationFn: (ids: string) => apiPost<{ ok: boolean }>(`/api/notifications/mark-read?ids=${ids}`),
    onSuccess: () => { setActionError(''); void invalidate() },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'Could not update notification status. Try again.'),
  })
  const lifecycle = useMutation({
    mutationFn: ({ id, action, minutes }: { id: string; action: LifecycleAction; minutes?: number }) =>
      apiPatch<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/lifecycle`, { action, ...(minutes ? { minutes } : {}) }),
    onSuccess: () => {
      setSnoozeFor(null)
      setActionError('')
      void invalidate()
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'That notification action failed. Please try again.'),
  })
  const clearAll = useMutation({
    mutationFn: () => apiDelete<{ ok: boolean }>('/api/notifications?ids=all'),
    onSuccess: () => {
      setConfirmClear(false)
      setActionError('')
      void invalidate()
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'Could not clear notifications. Please try again.'),
  })

  const notifications = data?.pages.flatMap((page) => page.notifications) ?? []
  const { visible, tabCounts } = useMemo(() => {
    // Share one clock snapshot between the selected tab and every count. This
    // keeps snooze-expiry boundaries consistent during the same render.
    const now = Date.now()
    return {
      visible: notifications.filter((notification) => matchesNotificationTab(notification, tab, now)),
      tabCounts: {
        new: notifications.filter((notification) => matchesNotificationTab(notification, 'new', now)).length,
        action: notifications.filter((notification) => matchesNotificationTab(notification, 'action', now)).length,
        scheduled: notifications.filter((notification) => matchesNotificationTab(notification, 'scheduled', now)).length,
        completed: notifications.filter((notification) => matchesNotificationTab(notification, 'completed', now)).length,
        archived: notifications.filter((notification) => matchesNotificationTab(notification, 'archived', now)).length,
      } satisfies Record<InboxTab, number>,
    }
  }, [notifications, tab])

  if (sessionLoading) return <ListingListSkeleton count={3} />
  if (!user) {
    return (
      <EmptyState
        title={copy.alerts.signInTitle}
        description={copy.alerts.signInSub}
        action={<Button onClick={() => useAppStore.getState().setAuthOpen(true)}>{copy.nav.signIn}</Button>}
      />
    )
  }
  if (isLoading) return <ListingListSkeleton count={3} />
  if (isError) return <ErrorState message={error instanceof Error ? error.message : 'Could not load notifications'} onRetry={() => refetch()} />

  function openAction(url: string) {
    const destination = notificationActionPath(url, window.location.origin)
    if (!destination) {
      setActionError('This notification link is no longer available or does not belong to Mudaala.')
      return
    }
    if (destination === '/#/messages') navigate({ name: 'messages' })
    else if (destination === '/#/enquiries') navigate({ name: 'enquiries' })
    else if (destination === '/#/publish') navigate({ name: 'publish' })
    else if (destination === '/#/account') navigate({ name: 'account' })
    else if (destination === '/#/business') navigate({ name: 'business' })
    else if (destination === '/#/partnerships') navigate({ name: 'partnerships' })
    else if (destination === '/#/mvps') navigate({ name: 'mvps' })
    else if (destination === '/#/home') navigate({ name: 'home' })
    else if (destination.startsWith('/#/shop/')) navigate({ name: 'shop', id: decodeURIComponent(destination.slice('/#/shop/'.length)) })
    else if (destination.startsWith('/#/listing/')) navigate({ name: 'listing', id: decodeURIComponent(destination.slice('/#/listing/'.length)) })
    else if (destination.startsWith('/#/edit/')) navigate({ name: 'edit', id: decodeURIComponent(destination.slice('/#/edit/'.length)) })
    else if (destination === '/admin#appeals-heading' || destination.startsWith('/sale-confirmation/')) window.location.assign(destination)
    else if (destination === '/#/notifications') navigate({ name: 'notifications' })
    else setActionError('Mudaala does not recognise this notification destination yet.')
  }

  function openNotification(n: NotificationT) {
    if (n.snoozedUntil) lifecycle.mutate({ id: n.id, action: 'read' })
    else if (!n.read) markRead.mutate(n.id)
    if (n.actionUrl) openAction(n.actionUrl)
    else if (n.listingId) navigate({ name: 'listing', id: n.listingId })
  }

  const unreadCount = data?.pages[0]?.unreadCount ?? 0

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1 press lg:hidden" onClick={() => navigate({ name: 'browse' })}>
            <ArrowLeft className="size-4" aria-hidden /> Back
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Your notifications</h1>
            <p className="text-xs text-muted-foreground">{unreadCount ? `${unreadCount} unread updates` : 'Your shop updates and reminders'}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {unreadCount > 0 ? (
            <Button size="sm" variant="outline" aria-label="Mark all notifications as read" className="gap-1.5 press" onClick={() => markRead.mutate('all')} disabled={markRead.isPending}>
              <CheckCheck className="size-4" aria-hidden /> <span className="hidden sm:inline">Read all</span>
            </Button>
          ) : null}
          {notifications.length > 0 ? (
            <Button size="sm" variant="ghost" className="gap-1.5 px-2 text-muted-foreground hover:text-destructive press" aria-label="Clear all alerts" onClick={() => setConfirmClear(true)} disabled={clearAll.isPending}>
              <Trash2 className="size-4" aria-hidden /><span className="hidden sm:inline">Clear</span>
            </Button>
          ) : null}
        </div>
      </div>

      {actionError ? <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">{actionError}</p> : null}

      <PushNotificationControl variant="prominent" />

      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Notification categories">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-label={`${item.label}, ${tabCounts[item.id]} notifications`}
            onClick={() => setTab(item.id)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
              tab === item.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-accent',
            )}
          >
            <span>{item.label}</span>
            {tabCounts[item.id] > 0 ? (
              <span className={cn(
                'min-w-4 rounded-full px-1 text-center text-[10px] font-semibold tabular-nums',
                tab === item.id ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-secondary text-foreground',
              )}>
                {tabCounts[item.id] > 99 ? '99+' : tabCounts[item.id]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card px-5 py-12 text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-accent text-primary"><Bell className="size-5" aria-hidden /></div>
          <p className="mt-3 text-sm font-semibold">{tab === 'new' ? copy.alerts.emptyTitle : `No ${tabs.find((item) => item.id === tab)?.label.toLowerCase()} notifications`}</p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{tab === 'new' ? copy.alerts.emptySub : 'Updates will appear here when they are available.'}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.map((n, i) => (
            <li key={n.id} className="animate-in fade-in slide-in-from-bottom-2" style={{ animationDuration: '260ms', animationDelay: `${Math.min(i, 8) * 35}ms`, animationFillMode: 'both' }}>
              <article className={cn(
                'overflow-hidden rounded-xl border bg-card transition-colors',
                !n.read && 'border-l-[3px] border-l-primary',
                n.priority === 'HIGH' && 'shadow-sm',
              )}>
                <button type="button" onClick={() => openNotification(n)} disabled={lifecycle.isPending || markRead.isPending} className="w-full p-4 text-left hover:bg-accent/30 disabled:cursor-wait disabled:opacity-70">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        {n.category === 'GROWTH' ? <span className="rounded-full bg-[#F5E8C8] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#76541B]">GROWTH COACH</span> : null}
                        {n.category === 'SOCIAL' ? <span className="rounded-full bg-[#E6EFE9] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#174A35]">PRODUCT INTEREST</span> : null}
                        {n.priority === 'HIGH' ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">PRIORITY</span> : null}
                        {!n.read ? <span className="size-1.5 rounded-full bg-primary" aria-label="Unread" /> : null}
                      </div>
                      <h2 className="text-sm font-semibold leading-snug">{n.title}</h2>
                    </div>
                    <time className="shrink-0 pt-0.5 text-[11px] text-muted-foreground">{timeAgo(n.createdAt)}</time>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{n.body}</p>
                  {n.actionLabel ? <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary">{n.actionLabel}<ExternalLink className="size-3.5" aria-hidden /></span> : null}
                  {n.snoozedUntil ? <p className="mt-2 text-xs text-muted-foreground">Reminder scheduled for {new Date(n.snoozedUntil).toLocaleString()}</p> : null}
                </button>

                <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-3 py-2">
                  {tab === 'archived' ? (
                    <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" onClick={() => lifecycle.mutate({ id: n.id, action: 'restore' })} disabled={lifecycle.isPending}>
                      <RotateCcw className="size-3.5" aria-hidden /> Restore
                    </Button>
                  ) : tab === 'completed' ? (
                    <span className="px-2 text-xs text-muted-foreground">Completed</span>
                  ) : tab === 'scheduled' ? (
                    <>
                      <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => openNotification(n)} disabled={lifecycle.isPending || markRead.isPending}>
                        <ExternalLink className="size-3.5" aria-hidden /> {n.actionLabel || 'Open reminder'}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" onClick={() => lifecycle.mutate({ id: n.id, action: 'unsnooze' })} disabled={lifecycle.isPending}>
                        <CheckCheck className="size-3.5" aria-hidden /> Cancel reminder
                      </Button>
                      <details className="ml-auto">
                        <summary className="flex h-8 cursor-pointer list-none items-center rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">More actions</summary>
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-1 rounded-lg border bg-card p-2">
                          <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-muted-foreground" onClick={() => lifecycle.mutate({ id: n.id, action: 'archive' })} disabled={lifecycle.isPending}><Archive className="size-3.5" aria-hidden /> Archive</Button>
                          <Button size="sm" variant="ghost" className="h-8 px-2 text-xs text-muted-foreground" onClick={() => lifecycle.mutate({ id: n.id, action: 'dismiss' })} disabled={lifecycle.isPending}>Dismiss</Button>
                        </div>
                      </details>
                    </>
                  ) : (
                    <>
                      {n.actionUrl ? <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => { if (!n.read) markRead.mutate(n.id); openAction(n.actionUrl!) }} disabled={markRead.isPending || lifecycle.isPending}><ExternalLink className="size-3.5" aria-hidden /> {n.actionLabel || 'Open action'}</Button> : null}
                      {n.actionUrl ? <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-primary" onClick={() => lifecycle.mutate({ id: n.id, action: 'complete' })} disabled={lifecycle.isPending}><CheckCheck className="size-3.5" aria-hidden /> Mark done</Button> : null}
                      <details className="ml-auto">
                        <summary className="flex h-8 cursor-pointer list-none items-center rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">More actions</summary>
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-1 rounded-lg border bg-card p-2">
                          {snoozeFor === n.id ? (
                            <>
                              {[15, 30, 60, 1440].map((minutes) => (
                                <Button key={minutes} size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => lifecycle.mutate({ id: n.id, action: 'snooze', minutes })} disabled={lifecycle.isPending}>
                                  {minutes === 1440 ? 'Tomorrow' : minutes === 60 ? '1 hour' : `${minutes} min`}
                                </Button>
                              ))}
                              <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setSnoozeFor(null)} disabled={lifecycle.isPending}>Cancel</Button>
                            </>
                          ) : (
                            <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-muted-foreground" onClick={() => setSnoozeFor(n.id)} disabled={lifecycle.isPending}><Clock3 className="size-3.5" aria-hidden /> Remind me</Button>
                          )}
                          <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-muted-foreground" onClick={() => lifecycle.mutate({ id: n.id, action: 'archive' })} disabled={lifecycle.isPending}><Archive className="size-3.5" aria-hidden /> Archive</Button>
                          <Button size="sm" variant="ghost" className="h-8 px-2 text-xs text-muted-foreground" onClick={() => lifecycle.mutate({ id: n.id, action: 'dismiss' })} disabled={lifecycle.isPending}>Dismiss</Button>
                        </div>
                      </details>
                    </>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      {hasNextPage ? (
        <div className="flex justify-center pt-1">
          <Button variant="outline" onClick={() => { void fetchNextPage() }} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? 'Loading older alerts…' : 'Load older alerts'}
          </Button>
        </div>
      ) : null}

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.alerts.clearTitle}</AlertDialogTitle>
            <AlertDialogDescription>{copy.alerts.clearBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" disabled={clearAll.isPending} onClick={(e) => { e.preventDefault(); if (!clearAll.isPending) clearAll.mutate() }}>
              {clearAll.isPending ? copy.alerts.clearing : copy.alerts.clearGo}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
