'use client'

import { useState } from 'react'
import { apiPost, clearSessionToken, storeSessionToken } from '@/lib/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type VerifyResponse = { authenticated: true; sessionToken?: string }

export function AdminMfaVerifyClient() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await apiPost<VerifyResponse>('/api/auth/admin-mfa/verify', { code })
      clearSessionToken()
      if (result.sessionToken) storeSessionToken(result.sessionToken)
      window.location.assign('/admin')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Verification failed. Sign in again and retry.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 max-w-sm space-y-4 rounded-xl border p-5">
      <div className="space-y-1.5">
        <Label htmlFor="admin-mfa-code">Authenticator or recovery code</Label>
        <Input
          id="admin-mfa-code"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40))}
          autoComplete="one-time-code"
          autoFocus
          required
        />
        <p className="text-xs text-muted-foreground">Enter the six-digit code from your authenticator, or one unused recovery code.</p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className="w-full" disabled={busy || code.trim().length < 6}>
        {busy ? 'Verifying…' : 'Verify administrator sign-in'}
      </Button>
      <p className="text-xs text-muted-foreground">This sign-in challenge expires after five minutes and can only be used once.</p>
    </form>
  )
}
