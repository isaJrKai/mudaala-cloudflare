'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Archive, ArrowDown, ChevronLeft, Mail, MoreHorizontal, Phone, Search, ShoppingBag, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { apiFetch } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { formatPhonePretty, telLink } from '@/lib/format'
import { quantityStepForUnit } from '@/lib/quantity-policy'

type InboxFilter = 'all' | 'unread' | 'archived' | 'needs_reply'
type InboxAction = 'MARK_READ' | 'MARK_UNREAD' | 'ARCHIVE' | 'UNARCHIVE' | 'DELETE_FROM_INBOX'
type Draft = { body: string; clientMessageId: string }
type BusinessProduct = { id: string; name: string; listingId: string | null; unit: string; currency: string; sellingPrice: number; trackInventory: boolean; stockOnHand: number; archived: boolean }
type BasketEnquiryItem = {
  listingId: string
  title: string
  quantity: number
  price: number | null
  currency: string
  unit: string | null
  availabilityStatus: 'UNKNOWN' | 'IN_STOCK' | 'AVAILABLE_ON_ORDER' | 'OUT_OF_STOCK'
}

type Enquiry = {
  id: string
  kind: 'PRODUCT_ENQUIRY' | 'WHOLESALE_APPLICATION'
  status: string
  followUpConsentAt: string | null
  role: 'MERCHANT' | 'SHOPPER'
  contextRole: 'RETAILER' | 'WHOLESALER' | null
  contextLabel: string
  canSend: boolean
  listing: { id: string; title: string; status: string; photos: string[]; currentPrice: number | null; currency: string; unit: string | null; variantSnapshot: unknown }
  basketItems?: BasketEnquiryItem[]
  shopName: string
  contactChannel: string
  counterpart: { id: string | null; name: string; photoUrl: string | null; profileHref: string | null; profileType: 'SHOP' | 'MEMBER' }
  sellerPhone: string | null
  lastMessage: { body: string; senderType: string; createdAt: string; deliveryStatus: string } | null
  lastMessageAt: string
  isUnread: boolean
  isArchived: boolean
  recordedSale: { id: string; status: string; soldAt: string; buyerConfirmedAt: string | null } | null
}

type EnquiryMessage = {
  id: string
  senderType: 'MERCHANT' | 'SHOPPER' | 'SYSTEM'
  body: string
  deliveryStatus: string
  createdAt: string
  kind?: 'MESSAGE' | 'EVENT'
}

function mergeMessages(current: EnquiryMessage[], incoming: EnquiryMessage[]): EnquiryMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => {
    const time = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    if (time !== 0) return time
    if (a.senderType === 'SYSTEM' && b.senderType !== 'SYSTEM') return -1
    if (b.senderType === 'SYSTEM' && a.senderType !== 'SYSTEM') return 1
    return a.id.localeCompare(b.id)
  })
}


function conversationKey(item: Pick<Enquiry, 'id' | 'kind'>): string {
  return (item.kind === 'PRODUCT_ENQUIRY' ? 'P:' : 'W:') + item.id
}

function messageUrl(key: string, limit = 50): string {
  const id = encodeURIComponent(key.slice(2))
  return key.startsWith('W:')
    ? '/api/conversations/wholesale/' + id + '/messages?limit=' + limit
    : '/api/enquiries/' + id + '/messages?limit=' + limit
}

function dayLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date)
}

function formatMoney(value: number, currency: string): string {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value) }
  catch { return currency + ' ' + value.toLocaleString() }
}

function mergeInbox(current: Enquiry[], incoming: Enquiry[]): Enquiry[] {
  const byKey = new Map(current.map((item) => [conversationKey(item), item]))
  for (const item of incoming) byKey.set(conversationKey(item), item)
  return [...byKey.values()].sort((a, b) => {
    const time = new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    return time || conversationKey(b).localeCompare(conversationKey(a))
  })
}

function conversationsUrl(filter: InboxFilter, search: string, cursor?: string | null): string {
  const params = new URLSearchParams({ limit: '40', filter })
  if (search) params.set('q', search)
  if (cursor) params.set('cursor', cursor)
  return '/api/conversations?' + params.toString()
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase() || 'M'
}

function CounterpartyAvatar({ name, photoUrl, size = 'md' }: { name: string; photoUrl: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const dimensions = size === 'sm' ? 'size-9 text-xs' : size === 'lg' ? 'size-12 text-base' : 'size-10 text-sm'
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary font-semibold text-muted-foreground ${dimensions}`} aria-hidden="true">
      {photoUrl ? <img src={photoUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" /> : initials(name)}
    </span>
  )
}

function timeLabel(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date)
}

export function EnquiriesView({ shopperOnly = false }: { shopperOnly?: boolean }) {
  const { user, isLoading } = useSession()
  const userId = user?.id
  const { navigate, setAuthOpen } = useAppStore()
  const [items, setItems] = useState<Enquiry[]>([])
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedSnapshot, setSelectedSnapshot] = useState<Enquiry | null>(null)
  const [mobilePane, setMobilePane] = useState<'inbox' | 'conversation'>('inbox')
  const [messages, setMessages] = useState<EnquiryMessage[]>([])
  const [messagesFor, setMessagesFor] = useState<{ userId: string; enquiryId: string } | null>(null)
  const [messageError, setMessageError] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [refreshing, setRefreshing] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [searchInput, setSearchInput] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const messagesRef = useRef<EnquiryMessage[]>([])
  const [consentSaving, setConsentSaving] = useState(false)
  const [saleOpen, setSaleOpen] = useState(false)
  const [saleProducts, setSaleProducts] = useState<BusinessProduct[]>([])
  const [saleProductsLoading, setSaleProductsLoading] = useState(false)
  const [saleProductsError, setSaleProductsError] = useState('')
  const [saleProductId, setSaleProductId] = useState('')
  const [saleQuantity, setSaleQuantity] = useState('1')
  const [saleUnitPrice, setSaleUnitPrice] = useState('')
  const [saleChannel, setSaleChannel] = useState('IN_PERSON')
  const [saleRequestId, setSaleRequestId] = useState<string | null>(null)
  const [saleSaving, setSaleSaving] = useState(false)
  const [saleError, setSaleError] = useState('')
  const [saleNotice, setSaleNotice] = useState('')
  const [messageCursor, setMessageCursor] = useState<string | null>(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const selectedIdRef = useRef(selectedId)
  const userIdRef = useRef(userId)
  const selectedSnapshotRef = useRef<Enquiry | null>(null)
  const itemsRef = useRef<Enquiry[]>([])
  const loadedOlderRef = useRef(false)
  const requestSequenceRef = useRef(0)
  const messageViewportRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const scrollToBottomRef = useRef(false)
  const prependPositionRef = useRef<{ id: string; height: number; top: number } | null>(null)

  useEffect(() => {
    selectedIdRef.current = selectedId
    userIdRef.current = userId
  }, [selectedId, userId])

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  useEffect(() => {
    selectedSnapshotRef.current = selectedSnapshot
  }, [selectedSnapshot])

  // First-page loads respond to search and filters; periodic refreshes merge into
  // already loaded pages rather than replacing older conversations.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const requestId = ++requestSequenceRef.current
    loadedOlderRef.current = false
    itemsRef.current = []
    apiFetch<{ conversations: Enquiry[]; nextCursor: string | null }>(conversationsUrl(filter, searchTerm))
      .then((result) => {
        if (cancelled || requestId !== requestSequenceRef.current) return
        const accountItems = shopperOnly
          ? result.conversations.filter((item) => item.role === 'SHOPPER' || item.contextRole === 'RETAILER')
          : result.conversations
        itemsRef.current = accountItems
        setItems(accountItems)
        setNextCursor(result.nextCursor)
        const activeKey = selectedIdRef.current
        const nextKey = activeKey && accountItems.some((item) => conversationKey(item) === activeKey)
          ? activeKey
          : accountItems[0] ? conversationKey(accountItems[0]) : null
        selectedIdRef.current = nextKey
        setSelectedSnapshot(accountItems.find((item) => conversationKey(item) === nextKey) ?? null)
        setSelectedId(nextKey)
        setError('')
        setLoadedForUserId(userId)
      })
      .catch((err) => {
        if (cancelled || requestId !== requestSequenceRef.current) return
        setItems([])
        itemsRef.current = []
        setSelectedId(null)
        setSelectedSnapshot(null)
        setError(err instanceof Error ? err.message : 'Could not load enquiries.')
        setLoadedForUserId(userId)
      })
      .finally(() => {
        if (!cancelled && requestId === requestSequenceRef.current) setRefreshing(false)
      })
    return () => { cancelled = true }
  }, [userId, shopperOnly, filter, searchTerm])

  const refresh = useCallback(async () => {
    if (!userId) return
    setRefreshing(true)
    try {
      const result = await apiFetch<{ conversations: Enquiry[]; nextCursor: string | null }>(conversationsUrl(filter, searchTerm))
      const accountItems = shopperOnly
        ? result.conversations.filter((item) => item.role === 'SHOPPER' || item.contextRole === 'RETAILER')
        : result.conversations
      const existingItems = loadedForUserId === userId ? itemsRef.current : []
      const merged = mergeInbox(existingItems, accountItems)
      itemsRef.current = merged
      setItems(merged)
      const activeKey = selectedIdRef.current
      const nextKey = activeKey && merged.some((item) => conversationKey(item) === activeKey)
        ? activeKey
        : merged[0] ? conversationKey(merged[0]) : null
      selectedIdRef.current = nextKey
      setSelectedSnapshot(merged.find((item) => conversationKey(item) === nextKey) ?? null)
      setSelectedId(nextKey)
      if (!loadedOlderRef.current) setNextCursor(result.nextCursor)
      setLoadedForUserId(userId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load enquiries.')
    } finally {
      setRefreshing(false)
    }
  }, [userId, shopperOnly, filter, searchTerm, loadedForUserId])

  const loadMore = useCallback(async () => {
    const cursor = loadedForUserId === userId ? nextCursor : null
    if (!userId || !cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const result = await apiFetch<{ conversations: Enquiry[]; nextCursor: string | null }>(
        conversationsUrl(filter, searchTerm, cursor),
      )
      const accountItems = shopperOnly
        ? result.conversations.filter((item) => item.role === 'SHOPPER' || item.contextRole === 'RETAILER')
        : result.conversations
      const merged = mergeInbox(itemsRef.current, accountItems)
      itemsRef.current = merged
      setItems(merged)
      setNextCursor(result.nextCursor)
      loadedOlderRef.current = true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load older conversations.')
    } finally {
      setLoadingMore(false)
    }
  }, [userId, nextCursor, loadedForUserId, loadingMore, shopperOnly, filter, searchTerm])

  // The previous account's inbox stays hidden until this account's response
  // arrives. This avoids briefly showing another account's private messages.
  const visibleItems = loadedForUserId === userId ? items : []
  const selected = loadedForUserId === userId
    ? visibleItems.find((item) => conversationKey(item) === selectedId) ?? (selectedSnapshot && conversationKey(selectedSnapshot) === selectedId ? selectedSnapshot : null)
    : null
  const visibleNextCursor = loadedForUserId === userId ? nextCursor : null
  const draftKey = userId && selectedId ? userId + '|' + selectedId : ''
  const currentDraft = draftKey ? drafts[draftKey] : undefined
  const draft = currentDraft?.body ?? ''
  const compatibleSaleProducts = saleProducts.filter((product) => !product.archived && (!product.listingId || product.listingId === selected?.listing.id))
  const selectedSaleProduct = compatibleSaleProducts.find((product) => product.id === saleProductId) ?? compatibleSaleProducts[0]
  const loading = Boolean(userId && loadedForUserId !== userId) || refreshing
  const variantSnapshot = selected?.listing.variantSnapshot && typeof selected.listing.variantSnapshot === 'object' ? selected.listing.variantSnapshot as { label?: unknown; sku?: unknown; price?: unknown } : null
  const snapshotPriceValue = typeof variantSnapshot?.price === 'number' ? variantSnapshot.price : typeof variantSnapshot?.price === 'string' && variantSnapshot.price.trim() ? Number(variantSnapshot.price) : null
  const hasSnapshotPrice = snapshotPriceValue !== null && Number.isFinite(snapshotPriceValue)

  useEffect(() => {
    if (!selectedId || !userId) return
    let cancelled = false
    nearBottomRef.current = true
    scrollToBottomRef.current = true
    apiFetch<{ messages: EnquiryMessage[]; nextCursor?: string | null }>(messageUrl(selectedId))
      .then((result) => {
        if (cancelled || selectedIdRef.current !== selectedId || userIdRef.current !== userId) return
        setMessages(result.messages)
        setMessageCursor(result.nextCursor ?? null)
        setMessagesFor({ userId, enquiryId: selectedId })
        setMessageError('')
      })
      .catch((err) => {
        if (cancelled || selectedIdRef.current !== selectedId || userIdRef.current !== userId) return
        setMessages([])
        setMessageCursor(null)
        setMessagesFor({ userId, enquiryId: selectedId })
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
      void apiFetch<{ messages: EnquiryMessage[]; nextCursor?: string | null }>(messageUrl(selectedId))
        .then((result) => {
          if (cancelled || selectedIdRef.current !== selectedId || userIdRef.current !== userId) return
          const knownIds = new Set(messagesRef.current.map((message) => message.id))
          const hasNewActivity = result.messages.some((message) => !knownIds.has(message.id))
          const merged = mergeMessages(messagesRef.current, result.messages)
          messagesRef.current = merged
          setMessages(merged)
          if (hasNewActivity) {
            if (nearBottomRef.current) {
              scrollToBottomRef.current = true
              const active = itemsRef.current.find((item) => conversationKey(item) === selectedId)
                ?? selectedSnapshotRef.current
              if (active && conversationKey(active) === selectedId) void updateInboxState(active, 'MARK_READ')
            } else {
              setHasNewMessages(true)
            }
          }
          setMessagesFor({ userId, enquiryId: selectedId })
          setMessageError('')
        })
        .catch(() => undefined)
    }, 12_000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedId, userId, selected?.role])

  const messagesLoading = Boolean(selectedId && (messagesFor?.userId !== userId || messagesFor?.enquiryId !== selectedId))
  const visibleMessages = messagesLoading ? [] : messages

  async function updateInboxState(item: Enquiry, action: InboxAction) {
    const key = conversationKey(item)
    try {
      await apiFetch('/api/conversations/inbox-state', {
        method: 'POST',
        body: JSON.stringify({ kind: item.kind, id: item.id, action }),
      })
      const shouldRemove = action === 'DELETE_FROM_INBOX' ||
        (action === 'ARCHIVE' && filter !== 'archived') ||
        (action === 'UNARCHIVE' && filter === 'archived') ||
        (action === 'MARK_READ' && filter === 'unread')
      if (shouldRemove) {
        const remaining = itemsRef.current.filter((entry) => conversationKey(entry) !== key)
        itemsRef.current = remaining
        setItems(remaining)
        if (action === 'MARK_READ' && selectedIdRef.current === key) {
          setSelectedSnapshot((current) => current && conversationKey(current) === key ? { ...current, isUnread: false } : current)
        } else if (selectedIdRef.current === key) {
          const next = remaining[0] ?? null
          selectedIdRef.current = next ? conversationKey(next) : null
          setSelectedSnapshot(next)
          setSelectedId(next ? conversationKey(next) : null)
          setMobilePane('inbox')
        }
      } else {
        const updated = itemsRef.current.map((entry) => conversationKey(entry) !== key ? entry : ({
          ...entry,
          isUnread: action === 'MARK_UNREAD' ? true : action === 'MARK_READ' ? false : entry.isUnread,
          isArchived: action === 'ARCHIVE' ? true : action === 'UNARCHIVE' ? false : entry.isArchived,
        }))
        itemsRef.current = updated
        setItems(updated)
        if (selectedIdRef.current === key) {
          setSelectedSnapshot((current) => current && conversationKey(current) === key
            ? { ...current, isUnread: action === 'MARK_UNREAD' ? true : action === 'MARK_READ' ? false : current.isUnread, isArchived: action === 'ARCHIVE' ? true : action === 'UNARCHIVE' ? false : current.isArchived }
            : current)
        }
      }
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this conversation.')
    }
  }

  function selectConversation(item: Enquiry) {
    const key = conversationKey(item)
    selectedIdRef.current = key
    setSelectedSnapshot(item)
    setSelectedId(key)
    setMobilePane('conversation')
    setSaleOpen(false)
    setSaleNotice('')
    setSaleError('')
    setHasNewMessages(false)
    if (item.isUnread) void updateInboxState(item, 'MARK_READ')
  }

  async function loadEarlierMessages() {
    if (!selected || !selectedId || !messageCursor || loadingEarlier) return
    const viewport = messageViewportRef.current
    if (viewport) prependPositionRef.current = { id: selectedId, height: viewport.scrollHeight, top: viewport.scrollTop }
    setLoadingEarlier(true)
    try {
      const historyUrl = selected.kind === 'WHOLESALE_APPLICATION'
        ? '/api/conversations/wholesale/' + encodeURIComponent(selected.id) + '/messages'
        : '/api/enquiries/' + encodeURIComponent(selected.id) + '/messages'
      const result = await apiFetch<{ messages: EnquiryMessage[]; nextCursor: string | null }>(
        historyUrl + '?limit=50&cursor=' + encodeURIComponent(messageCursor),
      )
      if (selectedIdRef.current !== selectedId || userIdRef.current !== userId) return
      setMessages((current) => mergeMessages(current, result.messages))
      setMessageCursor(result.nextCursor)
      setMessagesFor({ userId: userId!, enquiryId: selectedId })
      setMessageError('')
    } catch (err) {
      prependPositionRef.current = null
      if (selectedIdRef.current === selectedId && userIdRef.current === userId) {
        setMessageError(err instanceof Error ? err.message : 'Could not load earlier messages.')
      }
    } finally {
      setLoadingEarlier(false)
    }
  }

  useEffect(() => {
    const viewport = messageViewportRef.current
    if (!viewport) return
    if (prependPositionRef.current) {
      const previous = prependPositionRef.current
      prependPositionRef.current = null
      if (previous.id === selectedId) {
        viewport.scrollTop = previous.top + (viewport.scrollHeight - previous.height)
        nearBottomRef.current = false
      }
      return
    }
    if (scrollToBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight
      nearBottomRef.current = true
      scrollToBottomRef.current = false
    }
  }, [messages, messagesFor, selectedId])

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const key = selectedId
    const item = selected
    const currentUserId = userId
    const message = draft.trim()
    const keyForDraft = currentUserId && key ? currentUserId + '|' + key : ''
    const requestId = (keyForDraft && drafts[keyForDraft]?.clientMessageId) || window.crypto.randomUUID()
    if (!key || !item || !currentUserId || !message || sending) return
    setSending(true)
    setError('')
    setMessageError('')
    try {
      const endpoint = item.kind === 'WHOLESALE_APPLICATION'
        ? '/api/conversations/wholesale/' + encodeURIComponent(item.id) + '/messages'
        : '/api/enquiries/' + encodeURIComponent(item.id) + '/messages'
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ message, clientMessageId: requestId }),
      })
      setDrafts((current) => {
        const next = { ...current }
        if (next[keyForDraft]?.clientMessageId === requestId) delete next[keyForDraft]
        return next
      })
      const result = await apiFetch<{ messages: EnquiryMessage[]; nextCursor?: string | null }>(messageUrl(key))
      if (selectedIdRef.current === key && userIdRef.current === currentUserId) {
        scrollToBottomRef.current = true
        setMessages((current) => mergeMessages(current, result.messages))
        setMessagesFor({ userId: currentUserId, enquiryId: key })
        setMessageCursor(result.nextCursor ?? messageCursor)
        setMessageError('')
      }
      await refresh()
    } catch (err) {
      // Text and request ID stay in the thread draft so retry is safe.
      setMessageError(err instanceof Error ? err.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  async function updateFollowUpConsent(item: Enquiry) {
    if (item.kind !== 'PRODUCT_ENQUIRY' || item.role !== 'SHOPPER' || item.status !== 'OPEN' || consentSaving) return
    setConsentSaving(true)
    try {
      const result = await apiFetch<{ followUpConsentAt: string | null }>(
        '/api/enquiries/' + encodeURIComponent(item.id) + '/follow-up-consent',
        { method: 'PATCH', body: JSON.stringify({ consent: !item.followUpConsentAt }) },
      )
      const updated = itemsRef.current.map((entry) => entry.id === item.id && entry.kind === item.kind
        ? { ...entry, followUpConsentAt: result.followUpConsentAt }
        : entry)
      itemsRef.current = updated
      setItems(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update follow-up permission.')
    } finally {
      setConsentSaving(false)
    }
  }

  async function openSalePanel() {
    setSaleOpen((current) => !current)
    setSaleError('')
    setSaleNotice('')
    if (saleProducts.length || saleProductsLoading) return
    setSaleProductsLoading(true)
    setSaleProductsError('')
    try {
      const result = await apiFetch<{ products: BusinessProduct[] }>('/api/my/business-products')
      setSaleProducts(result.products)
      const first = result.products.find((product) => !product.archived && (!product.listingId || product.listingId === selected?.listing.id))
      if (first) {
        setSaleProductId(first.id)
        setSaleUnitPrice(String(first.sellingPrice))
      }
    } catch (err) {
      setSaleProductsError(err instanceof Error ? err.message : 'Could not load your business products.')
    } finally {
      setSaleProductsLoading(false)
    }
  }

  async function submitSale(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || selected.kind !== 'PRODUCT_ENQUIRY' || selected.role !== 'MERCHANT' || !selectedSaleProduct || saleSaving) return
    const requestId = saleRequestId ?? window.crypto.randomUUID()
    setSaleRequestId(requestId)
    setSaleSaving(true)
    setSaleError('')
    setSaleNotice('')
    try {
      const result = await apiFetch<{
        sale: { id: string; status: string; soldAt: string; buyerConfirmedAt: string | null }
        replayed: boolean
      }>('/api/my/sales', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: requestId,
          enquiryId: selected.id,
          channel: saleChannel,
          items: [{
            productId: selectedSaleProduct.id,
            quantity: Number(saleQuantity),
            ...(saleUnitPrice.trim() ? { unitPrice: Number(saleUnitPrice) } : {}),
          }],
        }),
      })
      const updated = itemsRef.current.map((item) => conversationKey(item) === conversationKey(selected) ? {
        ...item,
        recordedSale: {
          id: result.sale.id,
          status: result.sale.status,
          soldAt: result.sale.soldAt,
          buyerConfirmedAt: result.sale.buyerConfirmedAt,
        },
      } : item)
      itemsRef.current = updated
      setItems(updated)
      setSaleNotice(result.replayed
        ? 'This sale was already saved. No duplicate sale or stock change was made.'
        : 'Sale recorded in your business records. Payment has not been verified by Mudaala.')
      setSaleRequestId(null)
      setSaleQuantity('1')
      await refresh()
    } catch (err) {
      setSaleError(err instanceof Error ? err.message : 'Could not record this sale.')
      // Keep the idempotency key when the response is uncertain; retry is safe.
    } finally {
      setSaleSaving(false)
    }
  }

  if (isLoading) return <div className="py-12 text-center text-sm text-muted-foreground">Loading your conversations…</div>
  if (!user) return <div className="rounded-lg border bg-card p-6 text-center"><h1 className="font-semibold">Sign in to view conversations</h1><p className="mt-1 text-sm text-muted-foreground">Messages about your products and enquiries you have sent appear here.</p><Button className="mt-4" onClick={() => setAuthOpen(true)}>Sign in</Button></div>

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={() => navigate({ name: shopperOnly ? 'browse' : 'business' })} className="mb-2 text-sm text-muted-foreground hover:text-foreground">{shopperOnly ? 'Back to Explore' : 'Business overview'}</button>
          <h1 className="text-xl font-semibold tracking-tight">{shopperOnly ? 'Messages' : 'Conversations'}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{shopperOnly ? 'Private conversations with shops and suppliers.' : 'One place for customer enquiries and supplier relationships.'}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>Refresh</Button>
      </div>

      {loadedForUserId === userId && error ? <p role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      <div className="grid h-[min(78dvh,820px)] min-h-[560px] overflow-hidden rounded-lg border bg-card md:grid-cols-[minmax(240px,0.85fr)_minmax(0,1.6fr)]">
        <aside className={`flex min-h-0 min-w-0 flex-col border-b md:border-b-0 md:border-r ${mobilePane === 'conversation' ? 'hidden md:flex' : 'flex'}`}>
          <div className="shrink-0 space-y-3 border-b px-3 py-3">
            <p className="text-sm font-semibold">Inbox <span className="ml-1 text-muted-foreground">({visibleItems.length})</span></p>
            <form onSubmit={(event) => {
              event.preventDefault()
              setItems([])
              itemsRef.current = []
              setSelectedId(null)
              setSelectedSnapshot(null)
              setNextCursor(null)
              loadedOlderRef.current = false
              setRefreshing(true)
              setError('')
              setSearchTerm(searchInput.trim())
            }} className="flex gap-2">
              <Input aria-label="Search conversations" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search conversations…" className="h-9 min-w-0" />
              <Button type="submit" size="icon" variant="outline" className="size-9 shrink-0" aria-label="Search conversations"><Search className="size-4" aria-hidden /></Button>
            </form>
            <div className="flex flex-wrap gap-1" aria-label="Inbox filters">
              {(['all', 'unread', 'archived', ...(!shopperOnly ? ['needs_reply' as const] : [])] as InboxFilter[]).map((value) => (
                <button key={value} type="button" onClick={() => {
                  setItems([])
                  itemsRef.current = []
                  setSelectedId(null)
                  setSelectedSnapshot(null)
                  setNextCursor(null)
                  loadedOlderRef.current = false
                  setRefreshing(true)
                  setError('')
                  setFilter(value)
                }} aria-pressed={filter === value}
                  className={filter === value ? 'rounded-md bg-secondary px-2.5 py-1.5 text-xs font-medium capitalize text-foreground' : 'rounded-md px-2.5 py-1.5 text-xs font-medium capitalize text-muted-foreground hover:bg-secondary/70 hover:text-foreground'}>
                  {value === 'needs_reply' ? 'Needs reply' : value}
                </button>
              ))}
            </div>
          </div>
          {loading && visibleItems.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Loading enquiries…</p> : null}
          {!loading && visibleItems.length === 0 ? <div className="p-5"><p className="text-sm font-medium">No conversations yet</p><p className="mt-1 text-xs text-muted-foreground">{shopperOnly ? 'When you contact a shop or supplier, the conversation will appear here.' : 'Customer enquiries and retailer applications will appear here.'}</p></div> : null}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {visibleItems.map((item) => {
              const key = conversationKey(item)
              return (
                <div key={key} className={selectedId === key ? 'flex items-stretch gap-1 border-b bg-secondary pr-1' : 'flex items-stretch gap-1 border-b pr-1 hover:bg-secondary/50'}>
                  <button type="button" onClick={() => selectConversation(item)} className="min-w-0 flex-1 px-3 py-3 text-left">
                    <span className="flex min-w-0 items-center gap-3">
                      <CounterpartyAvatar name={item.counterpart.name} photoUrl={item.counterpart.photoUrl} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className={item.isUnread ? 'truncate text-sm font-semibold' : 'truncate text-sm font-medium'}>{item.counterpart.name}</span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">{timeLabel(item.lastMessageAt)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{item.counterpart.profileType === 'SHOP' ? 'Mudaala shop' : 'Mudaala member'}</span>
                      </span>
                      {item.isUnread ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">{item.contextLabel} · {item.listing.title}</span>
                    <span className={item.isUnread ? 'mt-1 block truncate text-xs font-medium text-foreground' : 'mt-1 block truncate text-xs text-muted-foreground'}>{item.lastMessage?.body ?? (item.kind === 'WHOLESALE_APPLICATION' ? 'Application activity' : 'New enquiry')}</span>
                  </button>
                  <div className="flex shrink-0 items-start pt-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={'Manage conversation with ' + item.counterpart.name}><MoreHorizontal className="size-4" aria-hidden /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {item.isArchived
                          ? <DropdownMenuItem onSelect={() => void updateInboxState(item, 'UNARCHIVE')}><Undo2 className="size-4" aria-hidden /> Move to inbox</DropdownMenuItem>
                          : <DropdownMenuItem onSelect={() => void updateInboxState(item, 'ARCHIVE')}><Archive className="size-4" aria-hidden /> Archive</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => void updateInboxState(item, item.isUnread ? 'MARK_READ' : 'MARK_UNREAD')}>
                          <Mail className="size-4" aria-hidden /> {item.isUnread ? 'Mark read' : 'Mark unread'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => {
                          const confirmed = window.confirm('Delete this conversation from your inbox? It will be hidden only for you. The other participant keeps their copy, and Mudaala retains linked sales and report history. A new incoming message will bring it back to your inbox.')
                          if (confirmed) void updateInboxState(item, 'DELETE_FROM_INBOX')
                        }}><Trash2 className="size-4" aria-hidden /> Delete from my inbox</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              )
            })}
          </div>
          {visibleNextCursor ? <div className="border-t p-3"><Button type="button" variant="outline" size="sm" className="w-full" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load older conversations'}</Button></div> : null}
        </aside>

        <div className={`min-h-0 min-w-0 flex-col ${mobilePane === 'inbox' ? 'hidden md:flex' : 'flex'}`}>
          {selected ? <>
            <header className="shrink-0 space-y-2 border-b px-4 py-3">
              <div className="mb-1 flex items-center gap-2 md:hidden">
                <Button type="button" size="sm" variant="ghost" className="-ml-2 h-8 px-2" onClick={() => setMobilePane('inbox')}><ChevronLeft className="mr-1 size-4" aria-hidden /> Inbox</Button>
              </div>
              <div className="flex items-center gap-3">
                {selected.counterpart.profileHref
                  ? <a href={selected.counterpart.profileHref} aria-label={'View ' + selected.counterpart.name + ' profile'} className="rounded-full outline-offset-2 hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><CounterpartyAvatar name={selected.counterpart.name} photoUrl={selected.counterpart.photoUrl} size="lg" /></a>
                  : <CounterpartyAvatar name={selected.counterpart.name} photoUrl={selected.counterpart.photoUrl} size="lg" />}
                <div className="min-w-0 flex-1">
                  {selected.counterpart.profileHref
                    ? <a href={selected.counterpart.profileHref} className="block truncate text-sm font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{selected.counterpart.name}</a>
                    : <p className="truncate text-sm font-semibold">{selected.counterpart.name}</p>}
                  <p className="text-xs text-muted-foreground">{selected.counterpart.profileType === 'SHOP' ? 'View member & shop profile' : 'View member profile'}</p>
                </div>
                {selected.kind === 'PRODUCT_ENQUIRY' && selected.role === 'SHOPPER' && selected.sellerPhone
                  ? <Button asChild size="sm" variant="outline" className="h-8 shrink-0 gap-1.5"><a href={telLink(selected.sellerPhone)} aria-label={'Call ' + selected.shopName + ' at ' + formatPhonePretty(selected.sellerPhone)}><Phone className="size-3.5" aria-hidden /> Call shop</a></Button>
                  : null}
              </div>

              {selected.kind === 'PRODUCT_ENQUIRY' ? (
                selected.basketItems && selected.basketItems.length > 1 ? (
                  <div className="rounded-md border bg-background/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Basket enquiry</p>
                      <span className="text-xs text-muted-foreground">{selected.basketItems.length} products</span>
                    </div>
                    <ul className="mt-2 divide-y">
                      {selected.basketItems.map((item) => (
                        <li key={item.listingId} className="flex items-start justify-between gap-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{item.title}</p>
                            <a href={'/l/' + encodeURIComponent(item.listingId)} className="text-xs font-medium text-primary hover:underline">View product</a>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {item.availabilityStatus === 'IN_STOCK' ? 'In stock when sent' : item.availabilityStatus === 'OUT_OF_STOCK' ? 'Out of stock when sent' : item.availabilityStatus === 'AVAILABLE_ON_ORDER' ? 'Available on order when sent' : 'Availability unconfirmed when sent'}
                            </p>
                          </div>
                          <div className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                            <p>Qty {item.quantity}{item.unit ? ' ' + item.unit : ''}</p>
                            <p>{item.price !== null ? formatMoney(item.price, item.currency) + (item.unit ? ' / ' + item.unit : '') : 'Ask seller for price'}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded-md border bg-background/70 p-2.5">
                    {selected.listing.photos[0] ? <img src={selected.listing.photos[0]} alt="" className="size-12 shrink-0 rounded object-cover" /> : null}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{selected.listing.title}</p>
                      {typeof variantSnapshot?.label === 'string' ? <p className="truncate text-xs text-muted-foreground">Selected option: {variantSnapshot.label}{typeof variantSnapshot.sku === 'string' && variantSnapshot.sku ? ' · SKU ' + variantSnapshot.sku : ''}</p> : null}
                      {hasSnapshotPrice
                        ? <p className="text-xs text-muted-foreground">Price when you enquired: {formatMoney(snapshotPriceValue!, selected.listing.currency)}</p>
                        : selected.listing.currentPrice !== null
                          ? <p className="text-xs text-muted-foreground">Current asking price: {formatMoney(selected.listing.currentPrice, selected.listing.currency)}</p>
                          : <p className="text-xs text-muted-foreground">Ask the shop for today’s price</p>}
                    </div>
                    <a href={'/l/' + encodeURIComponent(selected.listing.id)} className="shrink-0 text-xs font-medium text-primary hover:underline">View listing</a>
                  </div>
                )
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-md border bg-background/70 px-3 py-2">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{selected.listing.title}</p><p className="text-xs text-muted-foreground">Wholesale relationship</p></div>
                  <button type="button" className="shrink-0 text-xs font-medium text-primary hover:underline" onClick={() => navigate({ name: 'partnerships' })}>Details</button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{selected.contextLabel} · {selected.status.toLowerCase()}</p>
                {selected.recordedSale?.status === 'COMPLETED' ? <span className="text-xs font-medium text-primary">Sale recorded</span> : null}
              </div>

              <details className="group rounded-md">
                <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground hover:text-foreground">Conversation details <span className="float-right transition-transform group-open:rotate-180">⌄</span></summary>
                <div className="mt-2 space-y-2 rounded-md border bg-background p-3">
                  {selected.kind === 'PRODUCT_ENQUIRY' ? <>
                    <p className="text-xs font-medium">Later follow-up permission</p>
                    {selected.role === 'SHOPPER' ? <>
                      <p className="text-xs leading-relaxed text-muted-foreground">This records whether you would permit a later, enquiry-specific follow-up. Mudaala does not send automatic check-ins in this release. It does not control ordinary replies while the enquiry is open and is not permission for unrelated promotions.</p>
                      <p className="text-xs">{selected.followUpConsentAt ? 'You have allowed a later follow-up.' : 'You have not allowed a later follow-up.'}</p>
                      {selected.status === 'OPEN'
                        ? <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void updateFollowUpConsent(selected)} disabled={consentSaving}>{consentSaving ? 'Saving…' : selected.followUpConsentAt ? 'Turn off follow-ups' : 'Allow one later follow-up'}</Button>
                        : <p className="text-xs text-muted-foreground">This enquiry is closed, so its follow-up permission can no longer be changed.</p>}
                    </> : <p className="text-xs text-muted-foreground">Customer permission for later follow-up: {selected.followUpConsentAt ? 'Allowed' : 'Not allowed'}. This does not affect replies while the enquiry is open.</p>}
                    {selected.recordedSale?.status === 'COMPLETED' ? <p className="text-xs text-muted-foreground">A sale has been recorded by the shop. {selected.recordedSale.buyerConfirmedAt ? 'The buyer confirmed receipt.' : 'This is a seller-entered record, not payment verification.'}</p> : null}
                  </> : <p className="text-xs leading-relaxed text-muted-foreground">Application decisions, private review notes and accepted supplier terms remain in Partnerships. This timeline contains messages and public application events only.</p>}
                </div>
              </details>

              {selected.kind === 'PRODUCT_ENQUIRY' && selected.role === 'MERCHANT' ? (
                <div className="space-y-2">
                  <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void openSalePanel()}><ShoppingBag className="mr-1.5 size-3.5" aria-hidden /> Record sale</Button>
                  {saleOpen ? <div className="rounded-md border bg-background p-3">
                    <p className="text-sm font-semibold">Record this enquiry’s sale</p>
                    <p className="mt-1 text-xs text-muted-foreground">This adds a seller-entered sale to your business records and links it to this enquiry. It does not verify payment or mean Mudaala received the money.</p>
                    {saleProductsLoading ? <p className="mt-2 text-xs text-muted-foreground">Loading your products…</p> : null}
                    {saleProductsError ? <p role="alert" className="mt-2 text-xs text-destructive">{saleProductsError}</p> : null}
                    {!saleProductsLoading && !saleProductsError && compatibleSaleProducts.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">No compatible active business products found. Add or link a product in <a href="/#/business" className="font-medium text-primary underline">My Business</a> first.</p> : null}
                    {compatibleSaleProducts.length > 0 ? <form className="mt-3 space-y-2" onSubmit={submitSale}>
                      <label className="block space-y-1 text-xs"><span className="font-medium">Product</span><select value={selectedSaleProduct?.id ?? ''} onChange={(event) => { const product = compatibleSaleProducts.find((entry) => entry.id === event.target.value); setSaleProductId(event.target.value); setSaleUnitPrice(product ? String(product.sellingPrice) : ''); setSaleRequestId(null) }} className="h-9 w-full rounded-md border bg-background px-2 text-sm">{compatibleSaleProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {formatMoney(product.sellingPrice, product.currency)}</option>)}</select></label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1 text-xs"><span className="font-medium">Quantity</span><Input type="number" min={selectedSaleProduct ? quantityStepForUnit(selectedSaleProduct.unit) : '1'} step={selectedSaleProduct ? quantityStepForUnit(selectedSaleProduct.unit) : '1'} value={saleQuantity} onChange={(event) => { setSaleQuantity(event.target.value); setSaleRequestId(null) }} className="h-9" required /></label>
                        <label className="block space-y-1 text-xs"><span className="font-medium">Unit price ({selectedSaleProduct?.currency ?? 'UGX'})</span><Input type="number" min="0" step="1" value={saleUnitPrice} onChange={(event) => { setSaleUnitPrice(event.target.value); setSaleRequestId(null) }} className="h-9" required /></label>
                      </div>
                      <label className="block space-y-1 text-xs"><span className="font-medium">How was it sold?</span><select value={saleChannel} onChange={(event) => { setSaleChannel(event.target.value); setSaleRequestId(null) }} className="h-9 w-full rounded-md border bg-background px-2 text-sm"><option value="IN_PERSON">At the shop / in person</option><option value="WHATSAPP">WhatsApp</option><option value="PHONE">Phone call</option><option value="OTHER">Other</option></select></label>
                      {saleError ? <p role="alert" className="text-xs text-destructive">{saleError}</p> : null}
                      <div className="flex flex-wrap items-center gap-2"><Button type="submit" size="sm" disabled={saleSaving || !selectedSaleProduct}>{saleSaving ? 'Recording…' : 'Save sale'}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setSaleOpen(false)} disabled={saleSaving}>Cancel</Button></div>
                    </form> : null}
                    {saleNotice ? <p role="status" className="mt-2 text-xs text-primary">{saleNotice}</p> : null}
                  </div> : null}
                </div>
              ) : null}
            </header>
            <div ref={messageViewportRef} onScroll={() => {
              const viewport = messageViewportRef.current
              if (!viewport) return
              nearBottomRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 90
              if (nearBottomRef.current) {
                setHasNewMessages(false)
                const active = itemsRef.current.find((item) => conversationKey(item) === selectedId)
                  ?? selectedSnapshotRef.current
                if (active && conversationKey(active) === selectedId && active.isUnread) void updateInboxState(active, 'MARK_READ')
              }
            }} className="relative min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
              {messagesLoading ? <p className="text-sm text-muted-foreground">Loading conversation…</p> : null}
              {!messagesLoading && messageCursor ? <div className="flex justify-center"><Button type="button" variant="ghost" size="sm" onClick={() => void loadEarlierMessages()} disabled={loadingEarlier}>{loadingEarlier ? 'Loading earlier messages…' : 'Load earlier messages'}</Button></div> : null}
              {!messagesLoading && messageError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>{messageError}</span><Button type="button" variant="link" size="sm" onClick={() => {
                if (!selectedId) return
                setMessagesFor(null)
                void apiFetch<{ messages: EnquiryMessage[]; nextCursor?: string | null }>(messageUrl(selectedId))
                  .then((result) => {
                    setMessages(result.messages)
                    setMessageCursor(result.nextCursor ?? null)
                    setMessagesFor({ userId: userId!, enquiryId: selectedId })
                    setMessageError('')
                  })
                  .catch((err) => setMessageError(err instanceof Error ? err.message : 'Could not reload messages.'))
              }}>Retry</Button></div> : null}
              {!messagesLoading && !messageError ? (() => {
                let previousDay = ''
                return visibleMessages.map((message) => {
                  const day = dayLabel(message.createdAt)
                  const showDay = day !== previousDay
                  previousDay = day
                  if (message.senderType === 'SYSTEM') return <div key={message.id} className="space-y-2">
                    {showDay ? <div className="flex justify-center"><span className="rounded-full bg-background px-2 py-1 text-[10px] text-muted-foreground">{day}</span></div> : null}
                    <div className="flex justify-center"><div className="max-w-[92%] rounded-full border bg-background px-3 py-1.5 text-center text-xs text-muted-foreground"><span>{message.body}</span><span className="ml-2 text-[10px]">{timeLabel(message.createdAt)}</span></div></div>
                  </div>
                  const mine = selected.role === 'MERCHANT'
                    ? message.senderType === 'MERCHANT'
                    : message.senderType === 'SHOPPER'
                  const deliveryLabel = selected.kind === 'WHOLESALE_APPLICATION' || selected.contactChannel === 'WEB'
                    ? 'Saved on Mudaala'
                    : message.deliveryStatus === 'PENDING'
                      ? 'Telegram delivery pending'
                      : message.deliveryStatus === 'FAILED'
                        ? 'Telegram delivery failed'
                        : 'Delivered on Telegram'
                  return <div key={message.id} className="space-y-2" data-message-side={mine ? 'outgoing' : 'incoming'}>
                    {showDay ? <div className="flex justify-center"><span className="rounded-full bg-background px-2 py-1 text-[10px] text-muted-foreground">{day}</span></div> : null}
                    <div className={mine ? 'flex justify-end' : 'flex justify-start'}>
                      <div className={mine ? 'max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-primary-foreground' : 'max-w-[85%] rounded-2xl rounded-bl-md bg-secondary px-3 py-2 text-foreground'}>
                        <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                        <p className={mine ? 'mt-1 text-[10px] text-primary-foreground/70' : 'mt-1 text-[10px] text-muted-foreground'}>
                          {timeLabel(message.createdAt)}
                          {mine ? <span className="ml-2">{deliveryLabel}</span> : null}
                        </p>
                      </div>
                    </div>
                  </div>
                })
              })() : null}
              {!messagesLoading && !messageError && visibleMessages.length === 0 ? <p className="text-sm text-muted-foreground">No messages in this conversation yet.</p> : null}
              {hasNewMessages ? <div className="sticky bottom-1 flex justify-center"><Button type="button" size="sm" variant="secondary" className="rounded-full shadow-sm" onClick={() => {
                const viewport = messageViewportRef.current
                if (viewport) viewport.scrollTop = viewport.scrollHeight
                setHasNewMessages(false)
                nearBottomRef.current = true
              }}><ArrowDown className="mr-1 size-3.5" aria-hidden /> New activity</Button></div> : null}
            </div>
            {selected.canSend ? <form onSubmit={sendMessage} className="sticky bottom-0 shrink-0 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <div className="flex items-end gap-2">
                <Textarea value={draft} onChange={(event) => {
                  const key = userId + '|' + selectedId
                  setDrafts((current) => ({ ...current, [key]: { body: event.target.value, clientMessageId: window.crypto.randomUUID() } }))
                }} rows={2} maxLength={1200} placeholder={selected.kind === 'WHOLESALE_APPLICATION' ? 'Write about this supplier application…' : 'Write a reply…'} className="min-h-11 max-h-36 resize-y" />
                <Button type="submit" disabled={!draft.trim() || sending}>{sending ? 'Sending…' : 'Send reply'}</Button>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{selected.kind === 'WHOLESALE_APPLICATION' ? 'Private to this retailer and supplier. Application decisions and agreed terms stay in Partnerships.' : 'Your messages are private to you and this shop.'}</p>
            </form> : <div className="shrink-0 border-t px-4 py-4 text-center text-xs text-muted-foreground">This conversation is read-only. Its history remains available to both parties.</div>}
          </> : <div className="flex flex-1 items-center justify-center p-8 text-center"><div><p className="text-sm font-medium">Select a conversation</p><p className="mt-1 text-xs text-muted-foreground">{shopperOnly ? 'Choose a shop or supplier conversation to read and reply.' : 'Choose a customer or retailer conversation to read and reply.'}</p></div></div>}
        </div>
      </div>
    </section>
  )
}
