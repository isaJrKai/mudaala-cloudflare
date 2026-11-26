'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'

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

type Props = {
  listingId: string
  variantId?: string
  shopName: string
  initialMessage: string
  label?: string
  className?: string
  variant?: 'default' | 'outline'
}

export function InAppEnquiryButton({
  listingId,
  variantId,
  shopName,
  initialMessage,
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

  function startEnquiry() {
    if (isLoading) return
    if (!user) {
      setAuthOpen(true)
      return
    }
    setDraft(initialMessage.slice(0, 1200))
    setError('')
    setOpen(true)
  }

  async function sendEnquiry() {
    const message = draft.trim()
    if (!message || sending) return
    setSending(true)
    setError('')
    try {
      const result = await apiFetch<{ conversationId: string }>('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({ listingId, ...(variantId ? { variantId } : {}), message }),
      })
      setOpen(false)
      toast({
        title: 'Enquiry sent',
        description: shopName + ' can reply in your Mudaala messages.',
      })
      navigate({ name: 'messages', id: result.conversationId })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your message could not be sent. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Button type="button" variant={variant} className={className} onClick={startEnquiry} disabled={isLoading}>
        <MessageCircle className="size-4" aria-hidden />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ask about this product</DialogTitle>
            <DialogDescription>
              Your enquiry goes to {shopName}&apos;s Mudaala Enquiries inbox with this product attached. You can continue the conversation from Messages.
            </DialogDescription>
          </DialogHeader>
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
              {sending ? 'Sending…' : 'Send enquiry'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
