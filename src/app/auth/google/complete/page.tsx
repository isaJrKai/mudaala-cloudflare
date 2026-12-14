import Link from 'next/link'
import { cookies } from 'next/headers'
import { GoogleSignupForm } from '@/components/commerce/google-signup-form'
import { db, withRequestDb } from '@/lib/db'
import { sha256Hex } from '@/lib/google-oidc'

export const dynamic = 'force-dynamic'

export default async function GoogleSignupPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('mudaala_google_signup')?.value ?? ''
  let draft: { displayName: string | null; email: string; expiresAt: Date; usedAt: Date | null } | null = null

  if (/^[a-f0-9]{64}$/.test(token)) {
    try {
      const tokenHash = await sha256Hex(token)
      draft = await withRequestDb(() =>
        db.googleSignupDraft.findUnique({
          where: { tokenHash },
          select: { displayName: true, email: true, expiresAt: true, usedAt: true },
        }),
      )
    } catch {
      // Keep the page safe and useful during a transient database outage. The
      // submit endpoint remains authoritative and returns its own error.
    }
  }

  const valid = Boolean(draft && !draft.usedAt && draft.expiresAt > new Date())

  return (
    <main className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6">
        {valid && draft ? (
          <>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Google account verified</p>
              <h1 className="text-2xl font-semibold tracking-tight">Finish creating your Mudaala account</h1>
              <p className="text-sm leading-6 text-muted-foreground">
                Add the name and phone number for your Mudaala account, then confirm your age and the legal terms.
              </p>
            </div>
            <GoogleSignupForm initialName={draft.displayName ?? ''} googleEmail={draft.email} />
          </>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Google registration</p>
            <h1 className="text-2xl font-semibold tracking-tight">This registration has expired</h1>
            <p className="text-sm leading-6 text-muted-foreground">
              No Mudaala account was created. Return to Mudaala and start Google registration again.
            </p>
            <Link href="/" className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">
              Return to Mudaala
            </Link>
          </div>
        )}
      </section>
    </main>
  )
}
