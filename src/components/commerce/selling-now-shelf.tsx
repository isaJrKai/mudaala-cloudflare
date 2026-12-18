'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Heart, MessageCircle, Pause, Plus, RefreshCw, ShoppingBag, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PhotoPicker } from '@/components/commerce/photo-picker'
import { InAppEnquiryButton } from '@/components/commerce/in-app-enquiry-button'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { useToast } from '@/hooks/use-toast'
import { apiFetch, apiGet } from '@/lib/client'
import { formatPrice } from '@/lib/format'
import { cn } from '@/lib/utils'
import { setSellingNowPresenceMarked } from '@/lib/selling-now-client'

type SellingNowOffer = {
  id: string
  title: string
  price: number | null
  currency: string
  photos: string[]
  details: string | null
  category: string
  shopName: string
  shopPhotoUrl: string | null
  area: string | null
  county: string | null
  activeUntil: string
  lastPushedAt: string
  likesCount: number
  commentsCount: number
  likedByMe: boolean
  isMine: boolean
}

type OwnOffer = {
  id: string
  title: string
  price: number | null
  currency: string
  photos: string[]
  details: string | null
  status: string
  activeUntil: string
  lastPushedAt: string
  expiresAt: string
  repostCount: number
  likesCount: number
  commentsCount: number
}

type OfferComment = {
  id: string
  body: string
  role: 'SELLER' | 'BUYER'
  authorLabel: string
  createdAt: string
}

function money(price: number | null, currency: string): string {
  return price === null ? 'Price on request' : formatPrice(price, null, currency)
}

function moneyShort(price: number | null, currency: string): string {
  if (price === null) return 'Price on request'
  const amount = new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(price)
  return currency + ' ' + amount
}

function isCurrent(activeUntil: string, expiresAt?: string): boolean {
  const now = Date.now()
  return new Date(activeUntil).getTime() > now && (!expiresAt || new Date(expiresAt).getTime() > now)
}

export function SellingNowShelf({ county }: { county?: string }) {
  const { user, isLoading } = useSession()
  const { setAuthOpen } = useAppStore()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState('')
  const [details, setDetails] = useState('')
  const [photos, setPhotos] = useState<string[]>([])
  const [commentDraft, setCommentDraft] = useState('')
  const [sharedDraftPending, setSharedDraftPending] = useState(false)
  const publishIdentity = useRef<{ fingerprint: string; id: string } | null>(null)
  const commentIdentity = useRef<{ offerId: string; body: string; id: string } | null>(null)

  useEffect(() => {
    const url = new URL(window.location.href)
    const sharedPhoto = url.searchParams.get('sellingNowPhoto')
    const sharedTitle = (url.searchParams.get('sellingNowTitle') || url.searchParams.get('sellingNowText') || '').trim()
    const sharedText = (url.searchParams.get('sellingNowText') || '').trim()
    const shareError = url.searchParams.get('sellingNowShareError')

    if (sharedPhoto) {
      // This URL was returned by Mudaala's authenticated, moderated upload
      // endpoint. Accept only a same-origin path or HTTPS storage URL.
      let validPhoto = false
      try {
        const photoUrl = new URL(sharedPhoto, window.location.origin)
        validPhoto = photoUrl.protocol === 'https:' ||
          (photoUrl.protocol === 'http:' && photoUrl.origin === window.location.origin)
      } catch {
        validPhoto = false
      }

      if (validPhoto) {
        window.setTimeout(() => {
          setPhotos([sharedPhoto])
          setTitle(sharedTitle.slice(0, 80))
          setDetails(sharedText && sharedText !== sharedTitle ? sharedText.slice(0, 140) : '')
          setSharedDraftPending(true)
        }, 0)
      } else {
        toast({ title: 'The shared photo could not be opened', description: 'Choose the photo from your gallery instead.', variant: 'destructive' })
      }
    }

    if (shareError) {
      if (shareError === 'account') {
        toast({ title: 'Sign in to share a product photo', description: 'Sign in to Mudaala, then share the photo again.' })
        window.setTimeout(() => setAuthOpen(true), 0)
      } else if (shareError === 'unsupported') {
        toast({ title: 'Open the installed Mudaala app', description: 'Photo sharing from other apps requires Mudaala to be installed on a supported device.' })
      } else {
        toast({ title: 'The photo could not be shared', description: 'Try again or choose it from your gallery.', variant: 'destructive' })
      }
    }

    if (sharedPhoto || shareError) {
      url.searchParams.delete('sellingNowPhoto')
      url.searchParams.delete('sellingNowTitle')
      url.searchParams.delete('sellingNowText')
      url.searchParams.delete('sellingNowShareError')
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    }
  }, [setAuthOpen, toast])

  useEffect(() => {
    if (!sharedDraftPending || isLoading) return
    const timer = window.setTimeout(() => {
      if (!user) {
        setAuthOpen(true)
        return
      }
      setCreateOpen(true)
      setSharedDraftPending(false)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [sharedDraftPending, isLoading, user?.id, setAuthOpen])

  const feedQuery = useQuery({
    queryKey: ['selling-now', 'feed', county ?? 'all'],
    queryFn: () => apiGet<{ offers: SellingNowOffer[] }>(
      '/api/selling-now' + (county ? '?county=' + encodeURIComponent(county) : ''),
    ),
    staleTime: 8_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })

  const mineQuery = useQuery({
    queryKey: ['selling-now', 'mine', user?.id ?? 'signed-out'],
    queryFn: () => apiGet<{ offers: OwnOffer[] }>('/api/selling-now/mine'),
    enabled: Boolean(user),
    staleTime: 10_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  })

  const offers = feedQuery.data?.offers ?? []
  const ownOffers = mineQuery.data?.offers ?? []
  const selectedOffer = useMemo(() => offers.find((offer) => offer.id === selectedId) ?? null, [offers, selectedId])

  const commentsQuery = useQuery({
    queryKey: ['selling-now', 'comments', selectedId],
    queryFn: () => apiGet<{ comments: OfferComment[] }>('/api/selling-now/' + encodeURIComponent(selectedId!) + '/comments'),
    enabled: Boolean(selectedId),
    staleTime: 3_000,
    refetchInterval: 8_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })

  const invalidateOffers = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['selling-now', 'feed'] }),
      queryClient.invalidateQueries({ queryKey: ['selling-now', 'mine'] }),
    ])
  }

  const publishMutation = useMutation({
    mutationFn: async () => {
      const parsedPrice = Number(price)
      if (!title.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0 || photos.length !== 1) {
        throw new Error('Add a product name, price and one photo.')
      }
      const intent = JSON.stringify({ title: title.trim(), price: parsedPrice, details: details.trim(), photoUrl: photos[0] })
      if (!publishIdentity.current || publishIdentity.current.fingerprint !== intent) {
        publishIdentity.current = { fingerprint: intent, id: crypto.randomUUID() }
      }
      return apiFetch('/api/selling-now', {
        method: 'POST',
        body: JSON.stringify({
          clientRequestId: publishIdentity.current.id,
          title: title.trim(),
          price: parsedPrice,
          details: details.trim() || undefined,
          photoUrl: photos[0],
        }),
      })
    },
    onSuccess: async () => {
      if (user?.id) setSellingNowPresenceMarked(user.id, true)
      publishIdentity.current = null
      setTitle('')
      setPrice('')
      setDetails('')
      setPhotos([])
      setCreateOpen(false)
      await invalidateOffers()
      toast({ title: 'You are selling now', description: 'Your offer is visible while you stay active on Mudaala.' })
    },
    onError: (error) => toast({
      title: 'Could not start selling',
      description: error instanceof Error ? error.message : 'Please try again.',
      variant: 'destructive',
    }),
  })

  const likeMutation = useMutation({
    mutationFn: async (offer: SellingNowOffer) => apiFetch(
      '/api/selling-now/' + encodeURIComponent(offer.id) + '/like',
      { method: 'PATCH', body: JSON.stringify({ liked: !offer.likedByMe }) },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['selling-now', 'feed'] })
    },
    onError: (error) => toast({
      title: 'Could not update like',
      description: error instanceof Error ? error.message : 'Please try again.',
      variant: 'destructive',
    }),
  })

  const actionMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'PAUSED' | 'SOLD' | 'WITHDRAWN' | 'REPOST' }) => {
      if (action === 'REPOST') {
        return apiFetch('/api/selling-now/' + encodeURIComponent(id) + '/repost', { method: 'POST' })
      }
      return apiFetch('/api/selling-now/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({ status: action }),
      })
    },
    onSuccess: async (_result, variables) => {
      await invalidateOffers()
      if (user?.id) {
        const anotherLiveOffer = ownOffers.some((offer) =>
          offer.id !== variables.id &&
          offer.status === 'LIVE' &&
          new Date(offer.activeUntil).getTime() > Date.now() &&
          new Date(offer.expiresAt).getTime() > Date.now(),
        )
        setSellingNowPresenceMarked(user.id, variables.action === 'REPOST' || anotherLiveOffer)
      }
      toast({ title: 'Offer updated' })
    },
    onError: (error) => toast({
      title: 'Offer could not be updated',
      description: error instanceof Error ? error.message : 'Please try again.',
      variant: 'destructive',
    }),
  })

  const commentMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId || !commentDraft.trim()) throw new Error('Write a comment first.')
      const message = commentDraft.trim()
      if (!commentIdentity.current ||
        commentIdentity.current.offerId !== selectedId ||
        commentIdentity.current.body !== message) {
        commentIdentity.current = { offerId: selectedId, body: message, id: crypto.randomUUID() }
      }
      const result = await apiFetch('/api/selling-now/' + encodeURIComponent(selectedId) + '/comments', {
        method: 'POST',
        body: JSON.stringify({ clientMessageId: commentIdentity.current.id, body: message }),
      })
      commentIdentity.current = null
      setCommentDraft('')
      return result
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['selling-now', 'comments', selectedId] }),
        queryClient.invalidateQueries({ queryKey: ['selling-now', 'feed'] }),
      ])
    },
    onError: (error) => toast({
      title: 'Comment could not be sent',
      description: error instanceof Error ? error.message : 'Please try again.',
      variant: 'destructive',
    }),
  })

  function startSelling() {
    if (!user) {
      setAuthOpen(true)
      return
    }
    setCreateOpen(true)
  }

  function likeOffer(offer: SellingNowOffer) {
    if (!user) {
      setAuthOpen(true)
      return
    }
    likeMutation.mutate(offer)
  }

  function sendComment() {
    if (!user) {
      setAuthOpen(true)
      return
    }
    commentMutation.mutate()
  }

  const visible = offers.length > 0 || Boolean(user)
  if (!visible) return null

  return (
    <section className="min-w-0 space-y-2" aria-labelledby="selling-now-heading" data-testid="selling-now-shelf">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 id="selling-now-heading" className="text-sm font-semibold">Selling Now</h2>
        </div>
        <div className="flex items-center gap-2">
          {user && ownOffers.length > 0 ? (
            <button type="button" onClick={() => setManageOpen(true)} className="text-xs font-medium text-muted-foreground hover:text-foreground">
              My offers ({ownOffers.length})
            </button>
          ) : null}
          <button
            type="button"
            onClick={startSelling}
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-secondary"
          >
            <Plus className="size-3.5" aria-hidden />
            Sell
          </button>
        </div>
      </div>

      {offers.length > 0 ? (
        <div className="flex min-w-0 gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]" aria-label="Active selling offers">
          {offers.map((offer) => (
            <div key={offer.id} className="flex shrink-0 items-center gap-2 rounded-full border bg-card py-1.5 pl-1.5 pr-3 shadow-none">
              <button
                type="button"
                onClick={() => setSelectedId(offer.id)}
                className="flex min-w-0 items-center gap-2 text-left"
                aria-label={'View ' + offer.title + ', ' + money(offer.price, offer.currency) + ', from ' + offer.shopName}
              >
                {offer.photos[0] ? (
                  <img src={offer.photos[0]} alt="" loading="lazy" className="size-10 shrink-0 rounded-full border object-cover" />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                    <ShoppingBag className="size-4" aria-hidden />
                  </span>
                )}
                <span className="w-[150px] min-w-0">
                  <span className="block truncate text-xs font-semibold">{offer.title}</span>
                  <span className="block truncate text-[11px] font-semibold tabular-nums text-foreground">{moneyShort(offer.price, offer.currency)}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {(offer.details ? offer.details + ' · ' : '') + offer.shopName}
                  </span>
                </span>
                <span className="ml-1 inline-flex items-center gap-1 text-[10px] text-emerald-700">
                  <span className="size-1.5 rounded-full bg-emerald-600" aria-hidden />
                  Active
                </span>
              </button>
              {offer.isMine ? (
                <button
                  type="button"
                  onClick={() => setManageOpen(true)}
                  className="ml-1 rounded-full px-1.5 py-1 text-[10px] text-muted-foreground hover:bg-secondary"
                  aria-label="Manage your live offer"
                >
                  •••
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No active offers right now.</p>
      )}

      <Dialog open={Boolean(selectedOffer)} onOpenChange={(open) => { if (!open) { setSelectedId(null); setCommentDraft(''); commentIdentity.current = null } }}>
        <DialogContent className="max-h-[88vh] max-w-lg overflow-y-auto">
          {selectedOffer ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedOffer.title}</DialogTitle>
                <DialogDescription>
                  {selectedOffer.shopName}{selectedOffer.area || selectedOffer.county ? ' · ' + [selectedOffer.area, selectedOffer.county].filter(Boolean).join(', ') : ''}
                </DialogDescription>
              </DialogHeader>
              {selectedOffer.photos[0] ? (
                <img src={selectedOffer.photos[0]} alt={selectedOffer.title} className="max-h-64 w-full rounded-md bg-secondary/30 object-contain" />
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-lg font-semibold tabular-nums">{money(selectedOffer.price, selectedOffer.currency)}</p>
                  {selectedOffer.details ? <p className="mt-0.5 text-xs text-muted-foreground">{selectedOffer.details}</p> : null}
                </div>
                {!selectedOffer.isMine ? (
                  <button
                    type="button"
                    onClick={() => likeOffer(selectedOffer)}
                    disabled={likeMutation.isPending}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs', selectedOffer.likedByMe ? 'border-rose-300 text-rose-700' : 'text-muted-foreground hover:bg-secondary')}
                    aria-pressed={selectedOffer.likedByMe}
                  >
                    <Heart className={cn('size-4', selectedOffer.likedByMe && 'fill-current')} aria-hidden />
                    {selectedOffer.likesCount}
                  </button>
                ) : (
                  <span className="text-xs text-muted-foreground">{selectedOffer.likesCount} likes</span>
                )}
              </div>

              <div className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">Live comments</p>
                  <span className="text-[10px] text-muted-foreground">{selectedOffer.commentsCount} comments</span>
                </div>
                <div className="max-h-44 space-y-2 overflow-y-auto" aria-live="polite">
                  {(commentsQuery.data?.comments ?? []).length > 0 ? (commentsQuery.data?.comments ?? []).map((comment) => (
                    <div key={comment.id} className="flex gap-2 text-xs">
                      <span className={cn('shrink-0 font-semibold', comment.role === 'SELLER' ? 'text-primary' : 'text-muted-foreground')}>
                        {comment.authorLabel}
                      </span>
                      <p className="min-w-0 flex-1 break-words">{comment.body}</p>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {new Date(comment.createdAt).toLocaleTimeString('en-UG', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  )) : (
                    <p className="py-3 text-center text-xs text-muted-foreground">No comments yet.</p>
                  )}
                </div>
                <div className="flex items-end gap-2">
                  <Textarea
                    value={commentDraft}
                    onChange={(event) => setCommentDraft(event.target.value.slice(0, 500))}
                    rows={2}
                    maxLength={500}
                    placeholder="Ask a quick question…"
                    className="min-h-10 flex-1 resize-none text-sm"
                    aria-label="Live offer comment"
                  />
                  <Button type="button" size="sm" onClick={sendComment} disabled={!commentDraft.trim() || commentMutation.isPending}>
                    <MessageCircle className="size-4" aria-hidden />
                    <span className="sr-only">Send comment</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {!selectedOffer.isMine ? (
                  <InAppEnquiryButton
                    sellingNowOfferId={selectedOffer.id}
                    shopName={selectedOffer.shopName}
                    initialMessage={'I would like to buy ' + selectedOffer.title + '. Is it still available?'}
                    label="Buy"
                    variant="outline"
                  />
                ) : null}
                {selectedOffer.isMine ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => { setSelectedId(null); setManageOpen(true) }}>
                    Manage offer
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={(open) => { if (!publishMutation.isPending) setCreateOpen(open) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Start selling</DialogTitle>
            <DialogDescription>A temporary offer. It does not add a product to your catalogue.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={title} onChange={(event) => setTitle(event.target.value.slice(0, 80))} maxLength={80} placeholder="Product name" aria-label="Product name" />
            <Input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" placeholder="Price (UGX)" aria-label="Price in Ugandan shillings" />
            <Input value={details} onChange={(event) => setDetails(event.target.value.slice(0, 140))} maxLength={140} placeholder="Short detail (optional)" aria-label="Short product detail" />
            <PhotoPicker value={photos} onChange={setPhotos} max={1} single label="Product photo" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={publishMutation.isPending}>Cancel</Button>
            <Button type="button" onClick={() => publishMutation.mutate()} disabled={publishMutation.isPending || !title.trim() || !(Number(price) > 0) || photos.length !== 1}>
              {publishMutation.isPending ? 'Publishing…' : 'Go live'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>My offers</DialogTitle>
            <DialogDescription>Repost an available offer to bring it back into the live feed.</DialogDescription>
          </DialogHeader>
          <div className="divide-y">
            {ownOffers.map((offer) => {
              const live = offer.status === 'LIVE' && isCurrent(offer.activeUntil, offer.expiresAt)
              const canRepush = ['LIVE', 'PAUSED'].includes(offer.status) && new Date(offer.expiresAt).getTime() > Date.now()
              return (
                <div key={offer.id} className="flex items-center gap-2 py-3">
                  {offer.photos[0] ? <img src={offer.photos[0]} alt="" className="size-11 shrink-0 rounded-md object-cover" /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{offer.title}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">{money(offer.price, offer.currency)}</p>
                    <p className="text-[10px] text-muted-foreground">{live ? 'Active' : offer.status === 'LIVE' ? 'Offline' : offer.status}</p>
                  </div>
                  {canRepush ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: offer.id, action: 'REPOST' })} disabled={actionMutation.isPending}>
                      <RefreshCw className="mr-1 size-3.5" aria-hidden />
                      Repost
                    </Button>
                  ) : null}
                  {offer.status === 'LIVE' ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => actionMutation.mutate({ id: offer.id, action: 'PAUSED' })} disabled={actionMutation.isPending} aria-label="Pause offer">
                      <Pause className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                  {canRepush ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => actionMutation.mutate({ id: offer.id, action: 'SOLD' })} disabled={actionMutation.isPending} aria-label="Mark as sold">
                      <Check className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                  {canRepush ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => actionMutation.mutate({ id: offer.id, action: 'WITHDRAWN' })} disabled={actionMutation.isPending} aria-label="End offer">
                      <X className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                </div>
              )
            })}
            {ownOffers.length === 0 ? <p className="py-4 text-sm text-muted-foreground">You have no offers yet.</p> : null}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
