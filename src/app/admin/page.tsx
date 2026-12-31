// /admin - platform overview and moderation desk. Server-checks the
// administrator allowlist before anything renders; API routes repeat the gate.
import Link from 'next/link'
import type { Metadata } from 'next'
import { forbidden, redirect } from 'next/navigation'
import { getCurrentSessionRecord } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { hasFreshAdminPasswordAndMfaSession } from '@/lib/admin-security'
import { isMediaTestAdmin, mediaTestingModeEnabled } from '@/lib/merchant-media'
import { withRequestDb, db } from '@/lib/db'
import { AdminAnalytics } from './analytics-dashboard'
import { DiscoveryExperimentPanel } from './discovery-experiment-panel'
import { ReportsDashboard } from './reports-dashboard'
import { FeedbackDashboard } from './feedback-dashboard'
import { AppealsDashboard } from './appeals-dashboard'
import { AdminDirectory } from './directory-dashboard'
import { AuditDashboard } from './audit-dashboard'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Admin · Mudaala',
  robots: { index: false, follow: false },
}

export default async function AdminPage() {
  // Production Prisma access is deliberately request-scoped. API routes get
  // this through route(); a Server Component must establish the same scope
  // itself before reading the session, or db.ts fails closed with HTTP 500.
  let access
  try {
    access = await withRequestDb(async () => {
      const session = await getCurrentSessionRecord()
      if (!session) return null
      const credential = await db.adminMfa.findUnique({
        where: { userId: session.userId },
        select: { enabledAt: true },
      })
      return { session, mfaEnabled: Boolean(credential?.enabledAt) }
    })
  } catch (error) {
    // Fail closed: if the session cannot be verified, never render admin data.
    // Keep the browser message useful without exposing DB/driver details.
    console.error(
      '[admin] session verification failed:',
      error instanceof Error ? error.name : 'unknown error',
    )
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-6">
        <nav aria-label="Admin navigation" className="mb-5">
          <Link href="/#/account" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            ← Back to my account
          </Link>
        </nav>
        <section role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-5">
          <h1 className="text-lg font-semibold">Admin dashboard temporarily unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            We couldn’t verify your admin session. No admin data has been loaded. Please try again shortly.
          </p>
          <Link href="/admin" className="mt-4 inline-flex rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent/50">
            Try again
          </Link>
        </section>
      </main>
    )
  }

  if (!access || !isAdminUser(access.session.user)) forbidden()
  if (!access.mfaEnabled || !hasFreshAdminPasswordAndMfaSession(access.session)) {
    redirect('/admin/security')
  }
  const user = access.session.user

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6">
      <nav aria-label="Admin navigation" className="mb-5">
        <Link href="/#/account" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          ← Back to my account
        </Link>
      </nav>
      <h1 className="text-lg font-semibold">Mudaala admin</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        A privacy-respecting view of platform growth, followed by the tools for reviewing reports.
      </p>
      <AdminAnalytics />
      <DiscoveryExperimentPanel />

      <nav aria-label="Admin work areas" className="sticky top-0 z-20 -mx-4 mt-5 flex gap-2 overflow-x-auto border-y bg-background/95 px-4 py-2 backdrop-blur">
        <a href="#directory-heading" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">Directory</a>
        <a href="#moderation-heading" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">Moderation</a>
        <a href="#appeals-heading" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">Appeals</a>
        <a href="#feedback-heading" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">Feedback</a>
        <a href="#audit-heading" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">History</a>
        {(!mediaTestingModeEnabled() || isMediaTestAdmin(user.id, isAdminUser(user))) ? <Link href="/admin/media" className="shrink-0 rounded-full border px-3 py-2 text-xs font-medium hover:bg-accent">Shop media review</Link> : null}
        {isMediaTestAdmin(user.id, isAdminUser(user)) ? <><Link href="/seller/media" className="shrink-0 rounded-full border border-[#47734d]/30 px-3 py-2 text-xs font-medium text-[#47734d] hover:bg-accent">Test merchant media</Link><Link href="/admin/advertising" className="shrink-0 rounded-full border border-[#47734d]/30 px-3 py-2 text-xs font-medium text-[#47734d] hover:bg-accent">Test advertising</Link></> : null}
      </nav>

      <section aria-labelledby="directory-heading" className="mt-8 scroll-mt-20 border-t pt-6">
        <h2 id="directory-heading" className="text-base font-semibold">People, shops & listings</h2>
        <p className="mt-1 text-sm text-muted-foreground">Search genuine platform records to investigate account, shop and listing issues. Private conversations and full contact numbers are not exposed here.</p>
        <AdminDirectory />
      </section>

      <section aria-labelledby="moderation-heading" className="mt-10 scroll-mt-20 border-t pt-6">
        <h2 id="moderation-heading" className="text-base font-semibold">Moderation</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Reports from buyers across Mudaala. Hide what breaks the rules, restore what was flagged by mistake, dismiss the rest.
        </p>
        <ReportsDashboard />
      </section>

      <section aria-labelledby="audit-heading" className="mt-10 scroll-mt-20 border-t pt-6">
        <h2 id="audit-heading" className="text-base font-semibold">Administrative history</h2>
        <p className="mt-1 text-sm text-muted-foreground">A timestamped record of moderation and admin actions. Automated actions are identified as System.</p>
        <AuditDashboard />
      </section>

      <section aria-labelledby="appeals-heading" className="mt-10 scroll-mt-20 border-t pt-6">
        <h2 id="appeals-heading" className="text-base font-semibold">Restriction appeals</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Dedicated case queue for account, shop and listing appeals. Review the case timeline, assign a moderator, request evidence, communicate with the owner and record a reasoned decision.
        </p>
        <AppealsDashboard />
      </section>

      <section aria-labelledby="feedback-heading" className="mt-10 scroll-mt-20 border-t pt-6">
        <h2 id="feedback-heading" className="text-base font-semibold">General feedback & support</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Bug reports, complaints, ideas and general support messages. Formal restriction appeals are handled in the separate case queue above.
        </p>
        <FeedbackDashboard />
      </section>
    </main>
  )
}
