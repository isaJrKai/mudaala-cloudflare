import type { Metadata } from 'next'
import { AdminMfaVerifyClient } from '@/components/admin/admin-mfa-verify-client'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Verify administrator · Mudaala', robots: { index: false, follow: false } }

export default function AdminMfaVerifyPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-12">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mudaala administrator</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Verify it’s you</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your password was accepted. Enter the code from your authenticator to finish signing in.
      </p>
      <AdminMfaVerifyClient />
      <p className="mt-5 text-xs text-muted-foreground">
        Lost your authenticator? Use one unused recovery code. If you no longer have either, contact the platform owner for a separately verified recovery process.
      </p>
      <a href="/" className="mt-5 inline-block text-sm underline underline-offset-4">Return to Mudaala</a>
    </main>
  )
}
