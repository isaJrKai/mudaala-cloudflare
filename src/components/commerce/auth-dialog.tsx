'use client'

import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { useToast } from '@/hooks/use-toast'
import { apiPost, storeSessionToken, notifySessionChanged, clearSessionToken } from '@/lib/client'
import { replaceTenantSession } from '@/lib/tenant-query-cache'
import type { SessionUser } from '@/lib/client'
import { useQueryClient } from '@tanstack/react-query'
import { useAppStore } from '@/lib/store'
import { registerSchema, loginSchema } from '@/lib/validation'
import { DEFAULT_COUNTRY } from '@/lib/constants'

export function AuthDialog() {
  const open = useAppStore((s) => s.authOpen)
  const setOpen = useAppStore((s) => s.setAuthOpen)
  const [tab, setTab] = useState<'signin' | 'register' | 'forgot'>('signin')

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold tracking-tight text-primary">Welcome to Mudaala</DialogTitle>
          <DialogDescription>One account for everything. Buy, sell, save searches and get alerts.</DialogDescription>
        </DialogHeader>
        {/* 'forgot' is a reachable tab value with no trigger - the Sign in form's
            "Forgot password?" link switches to it, so the TabsList stays two
            clearly-named doors. */}
        <Tabs value={tab} onValueChange={(v) => setTab(v as 'signin' | 'register' | 'forgot')}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="signin">Sign in</TabsTrigger>
            <TabsTrigger value="register">Create account</TabsTrigger>
          </TabsList>
          <TabsContent value="signin">
            <SignInForm onDone={() => setOpen(false)} onForgot={() => setTab('forgot')} />
          </TabsContent>
          <TabsContent value="register">
            <RegisterForm onDone={() => setOpen(false)} onSwitch={() => setTab('signin')} />
          </TabsContent>
          <TabsContent value="forgot">
            <ForgotPasswordForm onDone={() => setOpen(false)} onBack={() => setTab('signin')} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

// Dev-only demo accounts: one tap fills real seeded credentials. They are the
// fastest way for anyone reviewing the app to get in - no typing, no typos.
const DEMO_ACCOUNTS = [
  { label: 'Nakato Fresh Produce (Kampala)', phone: '0772123456' },
  { label: 'Kampalamart Scrap (Kampala)', phone: '0776123456' },
  { label: 'Gulu Agri Supplies (Gulu)', phone: '0712000001' },
] as const
const DEMO_PASSWORD = 'demo1234'

function DemoQuickFill({ onFill }: { onFill: (phone: string, password: string) => void }) {
  if (process.env.NODE_ENV !== 'development') return null
  return (
    <div className="mt-4 rounded-lg border border-dashed bg-secondary/40 p-3">
      <p className="text-xs font-medium text-muted-foreground">Demo accounts (development only)</p>
      <div className="mt-2 flex flex-col gap-1.5">
        {DEMO_ACCOUNTS.map((d) => (
          <button
            key={d.phone}
            type="button"
            onClick={() => onFill(d.phone, DEMO_PASSWORD)}
            className="flex items-center justify-between rounded-md border bg-card px-2.5 py-1.5 text-left text-xs hover:bg-accent"
          >
            <span className="font-medium">{d.label}</span>
            <span className="text-muted-foreground">{d.phone}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Password for all: {DEMO_PASSWORD}</p>
    </div>
  )
}

function SignInForm({ onDone, onForgot }: { onDone: () => void; onForgot: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function startGoogleSignIn() {
    setError(null)
    setBusy(true)
    try {
      const res = await apiPost<{ authorizationUrl: string }>('/api/auth/google/login/start', {})
      window.location.assign(res.authorizationUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in is unavailable. Please try again.')
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    const parsed = loginSchema.safeParse({ phone, password })
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      setError(first?.message ?? 'Check your details')
      return
    }

    setBusy(true)
    try {
      const res = await apiPost<{
        user?: SessionUser & { isAdmin?: boolean }
        sessionToken?: string
        adminMfaRequired?: boolean
      }>('/api/auth/login', parsed.data)
      if (res.adminMfaRequired) {
        // A password is only factor one for an enrolled administrator.
        clearSessionToken()
        window.location.assign('/admin/verify')
        return
      }
      if (!res.user) throw new Error('Sign in did not return an account')
      if (res.sessionToken) storeSessionToken(res.sessionToken)
      // Remove every cached response from the previous account before the
      // authenticated UI can render under the newly issued session.
      replaceTenantSession(queryClient, res.user)
      notifySessionChanged(res.user.id)
      if (res.user.isAdmin) {
        window.location.assign('/admin/security')
        return
      }
      toast({ title: `Signed in as ${res.user.name}` })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="signin-phone">Phone number</Label>
        <Input
          id="signin-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0772 345 678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
        />
        <p className="text-xs text-muted-foreground">Any Ugandan format works: 07…, 2567… or +2567…</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="signin-password">Password</Label>
        <div className="relative">
          <Input
            id="signin-password"
            className="pr-10"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
            {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
        <div className="relative flex justify-center"><span className="bg-background px-2 text-xs text-muted-foreground">or</span></div>
      </div>
      <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={startGoogleSignIn}>
        <svg aria-hidden="true" viewBox="0 0 48 48" className="mr-2 size-[18px] shrink-0" focusable="false">
          <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.6-4.1 6v5h6.6c3.9-3.6 6.1-8.7 6.1-14.7Z" />
          <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44Z" />
          <path fill="#FBBC05" d="M12.6 27.8a12 12 0 0 1 0-7.6V15H5.8a20 20 0 0 0 0 18Z" />
          <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.2C14.2 15.6 18.7 12 24 12Z" />
        </svg>
        Continue with Google
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        For Mudaala accounts that have already linked Google in Settings.
      </p>
      <p className="text-center">
        <button
          type="button"
          onClick={onForgot}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Forgot password?
        </button>
      </p>
      <DemoQuickFill
        onFill={(fillPhone, fillPassword) => {
          setPhone(fillPhone)
          setPassword(fillPassword)
          setError(null)
        }}
      />
    </form>
  )
}

function RegisterForm({ onDone, onSwitch }: { onDone: () => void; onSwitch: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [countryKey] = useState<string>(DEFAULT_COUNTRY)
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function startGoogleRegistration() {
    setErrors({})
    setBusy(true)
    try {
      const res = await apiPost<{ authorizationUrl: string }>('/api/auth/google/register/start', {})
      window.location.assign(res.authorizationUrl)
    } catch (error) {
      setErrors({ _: error instanceof Error ? error.message : 'Google registration is unavailable. Please try again.' })
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErrors({})

    const parsed = registerSchema.safeParse({ name, phone, country: countryKey, password, acceptTerms })
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_'
        if (!fieldErrors[key]) fieldErrors[key] = issue.message
      }
      setErrors(fieldErrors)
      return
    }
    // The checkbox is required - caught client-side with the same words the
    // server uses, so an unchecked box never even becomes a request.
    if (!acceptTerms) {
      setErrors({ acceptTerms: 'Confirm you are 18+ and accept the Terms and Privacy Policy' })
      return
    }

    setBusy(true)
    try {
      const res = await apiPost<{ user: SessionUser; sessionToken: string }>('/api/auth/register', parsed.data)
      if (res.sessionToken) storeSessionToken(res.sessionToken)
      replaceTenantSession(queryClient, res.user)
      notifySessionChanged(res.user.id)
      toast({ title: `Account created. Welcome, ${res.user.name}` })
      onDone()
    } catch (err) {
      const withFields = err as Error & { fields?: Record<string, string> }
      if (withFields.fields) setErrors(withFields.fields)
      else setErrors({ _: err instanceof Error ? err.message : 'Registration failed' })
    } finally {
      setBusy(false)
    }
  }

  // Native <select> on purpose: it opens the phone's own picker, which is far
  // easier for low-literacy users than a custom dropdown.
  return (
    <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="reg-name">Your name</Label>
        <Input
          id="reg-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Nalongo Hardware"
          maxLength={80}
          required
        />
        <p className="text-xs text-muted-foreground">You can create a separate shop profile later if you decide to sell on Mudaala.</p>
        {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
      </div>
      {/* Uganda is the only market for now - shown as fixed fact, not a
          choice, so nobody wonders whether their country is supported. */}
      <div className="space-y-1.5">
        <Label htmlFor="reg-country">Country</Label>
        <div
          id="reg-country"
          className="flex h-9 w-full items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground"
        >
          Uganda (+256)
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="reg-phone">Phone number</Label>
        <Input
          id="reg-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0772 345 678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
        />
        {errors.phone ? <p className="text-sm text-destructive">{errors.phone}</p> : null}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="reg-password">Password</Label>
        <div className="relative">
          <Input
            id="reg-password"
            className="pr-10"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
            {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">At least 8 characters.</p>
        {errors.password ? <p className="text-sm text-destructive">{errors.password}</p> : null}
      </div>
      {/* Required 18+ / Terms / Privacy confirmation - also enforced by the
          API, so an old client cannot skip it. */}
      <div className="space-y-1.5">
        <div className="flex items-start gap-2.5">
          <Checkbox
            id="reg-terms"
            checked={acceptTerms}
            onCheckedChange={(v) => setAcceptTerms(v === true)}
            className="mt-0.5"
          />
          <Label htmlFor="reg-terms" className="text-sm font-normal leading-snug">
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
      {errors._ ? (
        <p role="alert" className="text-sm text-destructive">
          {errors._}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Creating account…' : 'Create account'}
      </Button>
      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
        <div className="relative flex justify-center"><span className="bg-background px-2 text-xs text-muted-foreground">or</span></div>
      </div>
      <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={startGoogleRegistration}>
        <svg aria-hidden="true" viewBox="0 0 48 48" className="mr-2 size-[18px] shrink-0" focusable="false">
          <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.6-4.1 6v5h6.6c3.9-3.6 6.1-8.7 6.1-14.7Z" />
          <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44Z" />
          <path fill="#FBBC05" d="M12.6 27.8a12 12 0 0 1 0-7.6V15H5.8a20 20 0 0 0 0 18Z" />
          <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.2C14.2 15.6 18.7 12 24 12Z" />
        </svg>
        Continue with Google
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        We’ll ask for your phone number next. No separate password is needed.
      </p>
      <p className="text-center text-xs text-muted-foreground">
        Already registered?{' '}
        <button type="button" onClick={onSwitch} className="underline underline-offset-2">
          Sign in
        </button>
      </p>
    </form>
  )
}

// Two calm steps, no jargon: the phone, then the code from the SMS. The API
// answers the same way whether or not the number is registered, so the first
// screen never says "that number is wrong" - the code screen is where a real
// mismatch (wrong code, expired code) is explained, and always with the same
// sentence.
function ForgotPasswordForm({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { toast } = useToast()
  const [step, setStep] = useState<'phone' | 'code'>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function requestCode(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!phone.trim()) {
      setError('Enter your phone number first')
      return
    }

    setBusy(true)
    try {
      await apiPost<{ ok: boolean; message: string }>('/api/auth/forgot-password', { phone })
      // Same message either way - relay it as-is and move on to the code.
      setStep('code')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the code. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReset(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    setBusy(true)
    try {
      const res = await apiPost<{ ok: boolean; message: string }>('/api/auth/reset-password', {
        phone,
        code,
        newPassword,
      })
      toast({ title: res.message || 'Password updated' })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset the password. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'phone') {
    return (
      <form onSubmit={requestCode} className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="forgot-phone">Your phone number</Label>
          <Input
            id="forgot-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0772 345 678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <p className="text-xs text-muted-foreground">
            We will text you a 6-digit code if this number has an account.
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Sending code…' : 'Send code'}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          <button type="button" onClick={onBack} className="underline underline-offset-2">
            Back to sign in
          </button>
        </p>
      </form>
    )
  }

  return (
    <form onSubmit={submitReset} className="mt-4 space-y-3">
      <p className="text-sm text-muted-foreground">
        Enter the 6-digit code we sent to your phone, then choose a new password.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="forgot-code">Code from the SMS</Label>
        <Input
          id="forgot-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="forgot-password">New password</Label>
        <div className="relative">
          <Input
            id="forgot-password"
            className="pr-10"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
            {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">At least 8 characters, and not your phone number.</p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Updating password…' : 'Set new password'}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        <button type="button" onClick={onBack} className="underline underline-offset-2">
          Back to sign in
        </button>
      </p>
    </form>
  )
}
