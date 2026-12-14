'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { apiPost, storeSessionToken } from '@/lib/client'
import { googleRegisterSchema } from '@/lib/validation'

export function GoogleSignupForm({ initialName, googleEmail }: { initialName: string; googleEmail: string }) {
  const [name, setName] = useState(initialName)
  const [phone, setPhone] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrors({})

    const parsed = googleRegisterSchema.safeParse({ name, phone, acceptTerms })
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_'
        if (!next[key]) next[key] = issue.message
      }
      setErrors(next)
      return
    }
    if (!acceptTerms) {
      setErrors({ acceptTerms: 'Confirm you are 18+ and accept the Terms and Privacy Policy' })
      return
    }

    setBusy(true)
    try {
      const result = await apiPost<{ user: { id: string }; sessionToken?: string }>(
        '/api/auth/google/register/complete',
        parsed.data,
      )
      if (result.sessionToken) storeSessionToken(result.sessionToken)
      // Reload the storefront so its normal session bootstrap reads the newly
      // issued HttpOnly session cookie before any account UI is rendered.
      window.location.assign('/')
    } catch (error) {
      const withFields = error as Error & { fields?: Record<string, string> }
      if (withFields.fields) setErrors(withFields.fields)
      else setErrors({ _: error instanceof Error ? error.message : 'Could not complete registration. Please try again.' })
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-xs text-muted-foreground">Verified Google account: <span className="font-medium text-foreground">{googleEmail}</span></p>
      <div className="space-y-1.5">
        <Label htmlFor="google-reg-name">Your name or shop name</Label>
        <Input
          id="google-reg-name"
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Nalongo Hardware"
          maxLength={80}
          required
          disabled={busy}
        />
        {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="google-reg-country">Country</Label>
        <div
          id="google-reg-country"
          className="flex h-9 w-full items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground"
        >
          Uganda (+256)
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="google-reg-phone">Phone number</Label>
        <Input
          id="google-reg-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0772 345 678"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          required
          disabled={busy}
        />
        <p className="text-xs text-muted-foreground">Use the number buyers and your shop can reach you on.</p>
        {errors.phone ? <p className="text-sm text-destructive">{errors.phone}</p> : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-start gap-2.5">
          <Checkbox
            id="google-reg-terms"
            checked={acceptTerms}
            onCheckedChange={(value) => setAcceptTerms(value === true)}
            className="mt-0.5"
            disabled={busy}
          />
          <Label htmlFor="google-reg-terms" className="text-sm font-normal leading-snug">
            I am 18+ and accept the{' '}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:opacity-80">
              Terms
            </a>{' '}and{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:opacity-80">
              Privacy Policy
            </a>
          </Label>
        </div>
        {errors.acceptTerms ? <p className="text-sm text-destructive">{errors.acceptTerms}</p> : null}
      </div>

      {errors._ ? <p role="alert" className="text-sm text-destructive">{errors._}</p> : null}

      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Creating your account…' : 'Create account'}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Your Google account is your sign-in. No separate password is needed.
      </p>
      <p className="text-center text-xs text-muted-foreground">
        <a href="/" className="underline underline-offset-2 hover:text-foreground">Back to Mudaala</a>
      </p>
    </form>
  )
}
