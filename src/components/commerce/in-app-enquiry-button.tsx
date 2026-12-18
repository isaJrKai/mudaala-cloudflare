'use client'

import { useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'

const QUICK_PROMPTS = [
  'Is this still available?',
  'Can you share more details?',
  'Can I arrange collection?',
] as const
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiFetch } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { useToast } from '@/hooks/use-toast'
import { formatPrice } from '@/lib/format'
import { normalizeTagCode } from '@/lib/shop-tags'

function readSourceTagCode(): string | null {
  try {
    const key = 'mudaala:tag-source'
    const raw = window.sessionStorage.getItem(key)
    if (!raw) return null
    const stored = JSON.parse(raw) as { tagCode?: unknown; expiresAt?: unknown }
    if (typeof stored.expiresAt !== 'number' || stored.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(key)
      return null
    }
    return normalizeTagCode(stored.tagCode)
  } catch {
    return null
  }
}

function clearSourceTagCode() {
  try {
    window.sessionStorage.removeItem('mudaala:tag-source')
  } catch {
    // A completed enquiry remains successful even if browser storage is blocked.
  }
}

type BasketEnquiryItem = {
  listingId: string
  title: string
  qty: number
  price: number | null
  currency: string
  unit: string | null
}

type InitialEnquiryPayload = {
  listingId?: string
  sellingNowOfferId?: string
  sourceTagCode?: string
  variantId?: string
  items?: Array<{ listingId: string; qty: number }>
  message: string
}

type Props = {
  listingId?: string
  sellingNowOfferId?: string
  variantId?: string
  shopName: string
  initialMessage: string
  basketItems?: BasketEnquiryItem[]
  label?: string
  className?: string
  variant?: 'default' | 'outline'
}

export function InAppEnquiryButton({
  listingId,
  sellingNowOfferId,
  variantId,
  shopName,
  initialMessage,
  basketItems,
  label = 'Ask the shop',
  className,
  variant = 'outline',
}: Props) {
  const { user, isLoading } = useSession()
  const { navigate, setAuthOpen } = useAppStore()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(initialMessage.slice(0, 1200))
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const pendingRequest = useRef<{ key: string; intentBody: string; payload: InitialEnquiryPayload } | null>(null)

  function startEnquiry() {
    if (isLoading) return
    if (!user) {
      setAuthOpen(true)
      return
    }
    // Preserve the exact message from an uncertain prior attempt. The
    // pending UUID is only reusable with that same intent.
    if (!pendingRequest.current) setDraft(initialMessage.slice(0, 1200))
    setError('')
    setOpen(true)
  }

  async function sendEnquiry() {
    const message = draft.trim()
    if (!message || sending) return
    setSending(true)
    setError('')
    try {
      const intentPayload: InitialEnquiryPayload = {
        ...(listingId ? { listingId } : {}),
        ...(sellingNowOfferId ? { sellingNowOfferId } : {}),
        ...(variantId ? { variantId } : {}),
        ...(basketItems?.length ? { items: basketItems.map((item) => ({ listingId: item.listingId, qty: item.qty })) } : {}),
        message,
      }
      const intentBody = JSON.stringify(intentPayload)
      // Pin the complete first-attempt payload, including its tag attribution,
      // with the UUID. A tag expiring from sessionStorage must not turn a retry
      // after an uncertain response into a different logical submission.
      if (!pendingRequest.current || pendingRequest.current.intentBody !== intentBody) {
        const sourceTagCode = readSourceTagCode()
        pendingRequest.current = {
          key: crypto.randomUUID(),
          intentBody,
          payload: { ...intentPayload, ...(sourceTagCode ? { sourceTagCode } : {}) },
        }
      }
      await apiFetch('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({ ...pendingRequest.current.payload, clientMessageId: pendingRequest.current.key }),
      })
      pendingRequest.current = null
      clearSourceTagCode()
      setOpen(false)
      toast({
        title: 'Enquiry sent',
        description: shopName + ' can reply in your Mudaala messages.',
      })
      navigate({ name: 'messages' })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your message could not be sent. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Button type="button" variant={variant} className={className} onClick={startEnquiry} disabled={isLoading}>
        <MessageSquare className="size-4" aria-hidden />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(nextOpen) => {
        // Do not let Escape/backdrop dismissal interrupt an in-flight POST:
        // its outcome may be unknown to the browser, so the same UUID must
        // remain available for a retry if the response is lost.
        if (!nextOpen && sending) return
        // Keep the last logical submission key across dismissal. A network
        // failure may follow a successful server commit whose response was
        // lost; reopening and sending the same intent must replay, not duplicate.
        setOpen(nextOpen)
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {sellingNowOfferId ? 'Buy this offer' : basketItems?.length ? `Ask about ${basketItems.length} products` : 'Ask about this product'}
            </DialogTitle>
            <DialogDescription>
              {sellingNowOfferId
                ? `Send a buying request to ${shopName}. The shop will confirm availability and reply in your Mudaala messages.`
                : basketItems?.length
                  ? `Your one enquiry goes to ${shopName}'s Mudaala inbox with every product and quantity attached. Continue the same conversation from Messages.`
                  : `Your enquiry goes to ${shopName}'s Mudaala Enquiries inbox with this product attached. You can continue the conversation from Messages.`}
            </DialogDescription>
          </DialogHeader>
          {basketItems?.length ? (
            <div className="max-h-40 overflow-y-auto rounded-md border bg-secondary/30 px-3">
              <ul className="divide-y">
                {basketItems.map((item) => (
                  <li key={item.listingId} className="flex items-start justify-between gap-3 py-2 text-xs">
                    <span className="min-w-0 flex-1 font-medium">{item.title}</span>
                    <span className="shrink-0 text-right tabular-nums text-muted-foreground">
                      <span className="block">Qty {item.qty}{item.unit ? ` ${item.unit}` : ''}</span>
                      <span className="block">{item.price !== null ? formatPrice(item.price, item.unit, item.currency) : 'Ask seller'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={5}
            maxLength={1200}
            placeholder="Write your message to the seller…"
            aria-label="Your enquiry"
            autoFocus
          />
          <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
            {QUICK_PROMPTS.map((prompt) => (
              <Button key={prompt} type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => setDraft(prompt)} disabled={sending}>
                {prompt}
              </Button>
            ))}
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={sending}>Cancel</Button>
            <Button type="button" onClick={() => void sendEnquiry()} disabled={!draft.trim() || sending}>
              {sending ? 'Sending…' : sellingNowOfferId ? 'Send buying request' : 'Send enquiry'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
