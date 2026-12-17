import { forbidden, redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getCurrentSessionRecord } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { hasFreshAdminPasswordAndMfaSession, hasFreshAdminPasswordSession } from '@/lib/admin-security'
import { withRequestDb, db } from '@/lib/db'
import { AdminMfaSetupClient } from '@/components/admin/admin-mfa-setup-client'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Administrator security · Mudaala', robots: { index: false, follow: false } }

export default async function AdminSecurityPage() {
  const access = await withRequestDb(async () => {
    const session = await getCurrentSessionRecord()
    if (!session) return null
    const credential = await db.adminMfa.findUnique({
      where: { userId: session.userId },
      select: { enabledAt: true },
    })
    return { session, enabled: Boolean(credential?.enabledAt) }
  })

  if (!access || !isAdminUser(access.session.user)) forbidden()
  const freshPassword = hasFreshAdminPasswordSession(access.session)
  if (access.enabled && hasFreshAdminPasswordAndMfaSession(access.session)) redirect('/admin')

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <nav className="mb-6">
        <a href="/" className="text-sm text-muted-foreground underline underline-offset-4">Back to Mudaala</a>
      </nav>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Account security</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Administrator protection</h1>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        This additional security step applies only to the designated Mudaala administrator account. Shoppers and sellers are not affected.
      </p>
      <AdminMfaSetupClient mode={freshPassword && !access.enabled && !access.session.mfaVerifiedAt ? 'setup' : 'reauth'} />
    </main>
  )
}
