'use client'

import { useCallback, useEffect, useState } from 'react'
import { Phone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { apiFetch } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { formatPhonePretty, telLink } from '@/lib/format'

type ConversationRole = 'MERCHANT' | 'SHOPPER' | 'WHOLESALER' | 'RETAILER'
type Conversation = {
  id: string
  kind: 'PRODUCT_ENQUIRY' | 'SHOP' | 'WHOLESALE_APPLICATION'
  status: 'OPEN' | 'RESOLVED' | 'CLOSED' | 'ARCHIVED'
  role: ConversationRole
  title: string
  contextLabel: string
  contextStatus: string | null
  otherPartyName: string
  enquiryId: string | null
  listingId: string | null
  sellerPhone: string | null
  followUpConsentAt: string | null
  lastMessage: {
    body: string
    senderType: string
    senderUserId: string | null
    messageType: 'TEXT' | 'SYSTEM'
    createdAt: string
    deliveryStatus: string
  } | null
  lastMessageAt: string
}

type ConversationMessage = {
  id: string
  senderUserId: string | null
  senderType: ConversationRole | 'SYSTEM'
  messageType: 'TEXT' | 'SYSTEM'
  body: string
  deliveryStatus: string
  createdAt: string
}

function timeLabel(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function EnquiriesView({
  shopperOnly = false,
  initialConversationId,
}: {
  shopperOnly?: boolean
  initialConversationId?: string
}) {
  const { user, isLoading } = useSession()
  const userId = user?.id
  const { navigate, setAuthOpen } = useAppStore()
  const side = shopperOnly ? 'outgoing' : 'incoming'
  const [items, setItems] = useState<Conversation[]>([])
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId ?? null)
  const [mobilePane, setMobilePane] = useState<'inbox' | 'conversation'>(initialConversationId ? 'conversation' : 'inbox')
  const [messages, setMessages] = useState<ConversationMessage[]>([])
  const [messagesFor, setMessagesFor] = useState<{ userId: string; conversationId: string } | null>(null)
  const [messageError, setMessageError] = useState('')
  const [draft, setDraft] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!userId) return
    setRefreshing(true)
    setError('')
    try {
      const result = await apiFetch<{ conversations: Conversation[] }>(`/api/conversations?side=${side}`)
      setItems(result.conversations)
      setSelectedId((current) => {
        if (initialConversationId && result.conversations.some((item) => item.id === initialConversationId)) return initialConversationId
        if (current && result.conversations.some((item) => item.id === current)) return current
        return result.conversations[0]?.id ?? null
      })
      if (initialConversationId && result.conversations.some((item) => item.id === initialConversationId)) {
        setMobilePane('conversation')
      }
      setLoadedForUserId(userId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load conversations.')
      setItems([])
      setSelectedId(null)
      setLoadedForUserId(userId)
    } finally {
      setRefreshing(false)
    }
  }, [userId, side, initialConversationId])

  // Keep the previous account's private inbox hidden while the new account loads.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    apiFetch<{ conversations: Conversation[] }>(`/api/conversations?side=${side}`)
      .then((result) => {
        if (cancelled) return
        setItems(result.conversations)
        const preferred = initialConversationId && result.conversations.some((item) => item.id === initialConversationId)
          ? initialConversationId
          : result.conversations[0]?.id ?? null
        setSelectedId(preferred)
        setMobilePane(initialConversationId && preferred === initialConversationId ? 'conversation' : 'inbox')
        setError('')
        setLoadedForUserId(userId)
      })
      .catch((err) => {
        if (cancelled) return
        setItems([])
        setSelectedId(null)
        setError(err instanceof Error ? err.message : 'Could not load conversations.')
        setLoadedForUserId(userId)
      })
    return () => { cancelled = true }
  }, [userId, side, initialConversationId])

  const visibleItems = loadedForUserId === userId ? items : []
  const loading = Boolean(userId && loadedForUserId !== userId) || refreshing
  const selected = visibleItems.find((item) => item.id === selectedId) ?? null

  useEffect(() => {
    if (!selectedId || !userId) return
    let cancelled = false
    apiFetch<{ messages: ConversationMessage[] }>(`/api/conversations/${encodeURIComponent(selectedId)}/messages`)
      .then((result) => {
        if (cancelled) return
        setMessages(result.messages)
        setMessagesFor({ userId, conversationId: selectedId })
        setMessageError('')
      })
      .catch((err) => {
        if (cancelled) return
        setMessages([])
        setMessagesFor({ userId, conversationId: selectedId })
        setMessageError(err instanceof Error ? err.message : 'Could not load this conversation.')
      })
    return () => { cancelled = true }
  }, [selectedId, userId])

  useEffect(() => {
    if (!userId) return
    const interval = window.setInterval(() => { void refresh() }, 30_000)
    return () => window.clearInterval(interval)
  }, [userId, refresh])

  useEffect(() => {
    if (!selectedId || !userId) return
    let cancelled = false
    const interval = window.setInterval(() => {
      void apiFetch<{ messages: ConversationMessage[] }>(`/api/conversations/${encodeURIComponent(selectedId)}/messages`)
        .then((result) => {
          if (cancelled) return
          setMessages(result.messages)
          setMessagesFor({ userId, conversationId: selectedId })
          setMessageError('')
        })
        .catch(() => undefined)
    }, 12_000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedId, userId])

  const messagesLoading = Boolean(selectedId && (messagesFor?.userId !== userId || messagesFor?.conversationId !== selectedId))
  const visibleMessages = messagesLoading ? [] : messages

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = draft.trim()
    if (!selectedId || !userId || !message || sending || selected?.status !== 'OPEN') return
    setSending(true)
    setError('')
    try {
      await apiFetch(`/api/conversations/${encodeURIComponent(selectedId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      })
      setDraft('')
      const result = await apiFetch<{ messages: ConversationMessage[] }>(`/api/conversations/${encodeURIComponent(selectedId)}/messages`)
      setMessages(result.messages)
      setMessagesFor({ userId, conversationId: selectedId })
      setMessageError('')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  async function updateFollowUpConsent() {
    if (!selected?.enquiryId || selected.kind !== 'PRODUCT_ENQUIRY' || selected.role !== 'SHOPPER') return
    try {
      const result = await apiFetch<{ followUpConsentAt: string | null }>(
        `/api/enquiries/${encodeURIComponent(selected.enquiryId)}/follow-up-consent`,
        { method: 'PATCH', body: JSON.stringify({ consent: !selected.followUpConsentAt }) },
      )
      setItems((current) => current.map((item) => item.id === selected.id
        ? { ...item, followUpConsentAt: result.followUpConsentAt }
        : item))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update follow-up consent.')
    }
  }

  if (isLoading) return <div className="py-12 text-center text-sm text-muted-foreground">Loading your conversations…</div>
  if (!user) return (
    <div className="rounded-lg border bg-card p-6 text-center">
      <h1 className="font-semibold">Sign in to view conversations</h1>
      <p className="mt-1 text-sm text-muted-foreground">Product enquiries, shop messages and supplier conversations appear here.</p>
      <Button className="mt-4" onClick={() => setAuthOpen(true)}>Sign in</Button>
    </div>
  )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={() => navigate({ name: shopperOnly ? 'browse' : 'business' })} className="mb-2 text-sm text-muted-foreground hover:text-foreground">
            {shopperOnly ? 'Back to Explore' : 'Business overview'}
          </button>
          <h1 className="text-xl font-semibold tracking-tight">{shopperOnly ? 'Messages' : 'Enquiries'}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {shopperOnly
              ? 'Your conversations with shops and suppliers.'
              : 'Messages from customers and retailers who want to connect with your business.'}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>Refresh</Button>
      </div>

      {loadedForUserId === userId && error ? <p role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      <div className="grid min-h-[460px] overflow-hidden rounded-lg border bg-card md:grid-cols-[minmax(220px,0.8fr)_minmax(0,1.6fr)]">
        <aside className={`min-w-0 border-b md:border-b-0 md:border-r ${mobilePane === 'conversation' ? 'hidden md:block' : 'block'}`}>
          <div className="border-b px-4 py-3">
            <p className="text-sm font-semibold">Inbox <span className="ml-1 text-muted-foreground">({visibleItems.length})</span></p>
          </div>
          {loading && visibleItems.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Loading conversations…</p> : null}
          {!loading && visibleItems.length === 0 ? (
            <div className="p-5">
              <p className="text-sm font-medium">No conversations yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {shopperOnly
                  ? 'When you message a shop, ask about a product or apply to a supplier, your conversations will appear here.'
                  : 'When a customer or retailer messages your business, the conversation will appear here.'}
              </p>
            </div>
          ) : null}
          <div className="max-h-[520px] overflow-y-auto">
            {visibleItems.map((item) => (
              <button key={item.id} type="button" onClick={() => { setSelectedId(item.id); setMobilePane('conversation') }} className={`block w-full border-b px-4 py-3 text-left transition-colors hover:bg-secondary/60 ${selectedId === item.id ? 'bg-secondary' : ''}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{item.title}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{timeLabel(item.lastMessageAt)}</span>
                </span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">{item.otherPartyName} · {item.lastMessage?.body ?? item.contextLabel}</span>
                <span className="mt-1 block text-[11px] text-muted-foreground">{item.contextLabel} · {(item.contextStatus ?? item.status).toLowerCase().replace(/_/g, ' ')}</span>
              </button>
            ))}
          </div>
        </aside>

        <div className={`min-w-0 flex min-h-[460px] flex-col ${mobilePane === 'inbox' ? 'hidden md:flex' : 'flex'}`}>
          {selected ? <>
            <header className="border-b px-4 py-3">
              <div className="mb-2 flex items-center gap-2 md:hidden">
                <Button type="button" size="sm" variant="ghost" className="-ml-2 h-8 px-2" onClick={() => setMobilePane('inbox')}>← Back to inbox</Button>
              </div>
              <p className="text-sm font-semibold">{selected.title}</p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{selected.contextLabel} · {selected.otherPartyName} · {(selected.contextStatus ?? selected.status).toLowerCase().replace(/_/g, ' ')}</p>
                {selected.kind === 'PRODUCT_ENQUIRY' && selected.role === 'SHOPPER' && selected.sellerPhone
                  ? <Button asChild size="sm" variant="outline" className="h-8 gap-1.5"><a href={telLink(selected.sellerPhone)} aria-label={`Call shop at ${formatPhonePretty(selected.sellerPhone)}`}><Phone className="size-3.5" aria-hidden /> Call shop</a></Button>
                  : null}
              </div>
              {selected.kind === 'PRODUCT_ENQUIRY' && selected.role === 'SHOPPER' ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Allow the seller to send a later follow-up?</span>
                  <Button size="sm" variant={selected.followUpConsentAt ? 'outline' : 'secondary'} onClick={() => void updateFollowUpConsent()}>
                    {selected.followUpConsentAt ? 'Turn off follow-ups' : 'Allow follow-up'}
                  </Button>
                </div>
              ) : null}
            </header>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messagesLoading ? <p className="text-sm text-muted-foreground">Loading conversation…</p> : null}
              {!messagesLoading && messageError ? <p role="alert" className="text-sm text-destructive">{messageError}</p> : null}
              {!messagesLoading && !messageError ? visibleMessages.map((message) => {
                if (message.messageType === 'SYSTEM') {
                  return <div key={message.id} className="mx-auto max-w-[90%] rounded-md bg-secondary/60 px-3 py-2 text-center text-xs text-muted-foreground"><p>{message.body}</p><p className="mt-1 text-[10px]">{timeLabel(message.createdAt)}</p></div>
                }
                const mine = message.senderUserId === userId
                return (
                  <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-lg px-3 py-2 ${mine ? 'bg-primary text-primary-foreground' : 'bg-secondary text-foreground'}`}>
                      <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                      <p className={`mt-1 text-[10px] ${mine ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                        {timeLabel(message.createdAt)}
                        {mine && message.deliveryStatus === 'PENDING' ? ' · Telegram delivery pending' : mine && message.deliveryStatus === 'FAILED' ? ' · Telegram delivery failed' : ''}
                      </p>
                    </div>
                  </div>
                )
              }) : null}
              {!messagesLoading && !messageError && visibleMessages.length === 0 ? <p className="text-sm text-muted-foreground">No messages in this conversation yet.</p> : null}
            </div>
            {selected.status === 'OPEN' ? (
              <form onSubmit={sendMessage} className="border-t p-3">
                <div className="flex items-end gap-2">
                  <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} maxLength={1200} placeholder="Write a reply…" className="min-h-11 resize-y" />
                  <Button type="submit" disabled={!draft.trim() || sending}>{sending ? 'Sending…' : 'Send reply'}</Button>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Messages stay private to the participants in this conversation.</p>
              </form>
            ) : <div className="border-t p-3 text-center text-xs text-muted-foreground">This conversation is closed. Its history remains available to you.</div>}
          </> : <div className="flex flex-1 items-center justify-center p-8 text-center"><div><p className="text-sm font-medium">Select a conversation</p><p className="mt-1 text-xs text-muted-foreground">Choose a message to read and reply.</p></div></div>}
        </div>
      </div>
    </section>
  )
}
