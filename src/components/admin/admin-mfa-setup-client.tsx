'use client'

import { useState } from 'react'
import QRCode from 'react-qr-code'
import { apiPost, clearSessionToken } from '@/lib/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type SetupResponse = { secret: string; otpauthUri: string; manualEntryKey: string }
type ConfirmResponse = { enabled: true; recoveryCodes: string[]; recoveryCodeCount: number }

export function AdminMfaSetupClient({ mode }: { mode: 'setup' | 'reauth' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [setup, setSetup] = useState<SetupResponse | null>(null)
  const [code, setCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)

  async function beginSetup() {
    setBusy(true)
    setError(null)
    try {
      setSetup(await apiPost<SetupResponse>('/api/admin/mfa/enroll', {}))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start MFA setup')
    } finally {
      setBusy(false)
    }
  }

  async function confirmSetup(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await apiPost<ConfirmResponse>('/api/admin/mfa/confirm', { code })
      setRecoveryCodes(result.recoveryCodes)
      setSetup(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The authenticator code could not be verified')
    } finally {
      setBusy(false)
    }
  }

  async function signOutForFreshLogin() {
    setBusy(true)
    try {
      await apiPost<{ ok: boolean }>('/api/auth/logout', {})
    } finally {
      clearSessionToken()
      window.location.assign('/')
    }
  }

  async function copyRecoveryCodes() {
    if (!recoveryCodes) return
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'))
    } catch {
      setError('Clipboard access was unavailable. Copy the codes individually instead.')
    }
  }

  if (mode === 'reauth') {
    return (
      <section className="mt-6 max-w-xl rounded-xl border p-5">
        <h2 className="text-base font-semibold">Sign in again to continue</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Administrator access requires a recent password sign-in and a fresh authenticator check. Sign out, then sign in with your Mudaala password. If MFA is already enabled, you will be asked for its code.
        </p>
        <Button className="mt-5" onClick={signOutForFreshLogin} disabled={busy}>
          {busy ? 'Signing out…' : 'Sign out and sign in again'}
        </Button>
      </section>
    )
  }

  return (
    <section className="mt-6 max-w-xl space-y-5">
      {recoveryCodes ? (
        <div className="rounded-xl border p-5">
          <h2 className="text-base font-semibold">Save your recovery codes</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            MFA is enabled. Each recovery code works once. Store these somewhere private and separate from your phone. Mudaala will not show them again.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-2 rounded-lg bg-muted/50 p-4 font-mono text-sm sm:grid-cols-2">
            {recoveryCodes.map((value) => <code key={value}>{value}</code>)}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={copyRecoveryCodes}>Copy recovery codes</Button>
            <Button type="button" onClick={() => window.location.assign('/admin')}>Open admin dashboard</Button>
          </div>
        </div>
      ) : setup ? (
        <div className="rounded-xl border p-5">
          <h2 className="text-base font-semibold">Connect your authenticator</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Scan this QR code with Aegis, Google Authenticator, 1Password or another TOTP authenticator. The code changes every 30 seconds.
          </p>
          <div className="mt-4 inline-flex rounded-lg bg-white p-3">
            <QRCode value={setup.otpauthUri} size={190} />
          </div>
          <div className="mt-4 space-y-1">
            <Label htmlFor="admin-mfa-secret">Manual setup key</Label>
            <code id="admin-mfa-secret" className="block break-all rounded-md bg-muted p-3 text-sm">{setup.manualEntryKey}</code>
            <p className="text-xs text-muted-foreground">Keep this key private. Anyone who has it can generate your administrator codes.</p>
          </div>
          <form onSubmit={confirmSetup} className="mt-5 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-mfa-confirm-code">Six-digit code from your authenticator</Label>
              <Input
                id="admin-mfa-confirm-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Verifying…' : 'Verify and enable MFA'}
            </Button>
          </form>
        </div>
      ) : (
        <div className="rounded-xl border p-5">
          <h2 className="text-base font-semibold">Protect administrator access</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Add a second factor to the Mudaala administrator account. After setup, a password alone will no longer open the admin dashboard or authorize administrator APIs.
          </p>
          {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
          <Button className="mt-5" onClick={beginSetup} disabled={busy}>
            {busy ? 'Preparing secure setup…' : 'Set up authenticator'}
          </Button>
        </div>
      )}
    </section>
  )
}
