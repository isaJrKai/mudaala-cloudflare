'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiFetch } from '@/lib/client'
import { useSession } from '@/hooks/use-session'
import { useAppStore } from '@/lib/store'
import { useToast } from '@/hooks/use-toast'

const SHOP_PROMPTS = [
  'Are you open today?',
  'Where is your shop located?',
  'Do you have other options?',
] as const

export function ShopConversationButton({ shopOwnerId, shopName }: { shopOwnerId: string; shopName: string }) {
  const { user, isLoading } = useSession()
  const { navigate, setAuthOpen } = useAppStore()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  function start() {
    if (isLoading) return
    if (!user) {
      setAuthOpen(true)
      return
    }
    setDraft('')
    setError('')
    setOpen(true)
  }

  async function send() {
    const message = draft.trim()
    if (!message || sending) return
    setSending(true)
    setError('')
    try {
      const result = await apiFetch<{ conversationId: string; shopName: string }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ kind: 'SHOP', shopOwnerId, message }),
      })
      setOpen(false)
      toast({ title: 'Message sent', description: shopName + ' can reply in Mudaala Messages.' })
      navigate({ name: 'messages', id: result.conversationId })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your message could not be sent. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Button type="button" className="h-10 w-full gap-2 text-sm" onClick={start} disabled={isLoading}>
        <MessageCircle className="size-4" aria-hidden />
        Message the shop
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Message {shopName}</DialogTitle>
            <DialogDescription>
              Ask a general question about the shop. For a specific product, open that product and use its enquiry button.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={4}
            maxLength={1200}
            placeholder="What would you like to ask the shop?"
            aria-label="Your message to the shop"
            autoFocus
          />
          <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
            {SHOP_PROMPTS.map((prompt) => (
              <Button key={prompt} type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => setDraft(prompt)} disabled={sending}>
                {prompt}
              </Button>
            ))}
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={sending}>Cancel</Button>
            <Button type="button" onClick={() => void send()} disabled={!draft.trim() || sending}>
              {sending ? 'Sending…' : 'Send message'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
