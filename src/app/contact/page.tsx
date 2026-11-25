import type { Metadata } from 'next'
import Link from 'next/link'
import { LifeBuoy, Mail, MessageSquareWarning, ShieldAlert } from 'lucide-react'
import { SiteFooter } from '@/components/commerce/site-footer'

export const metadata: Metadata = {
  title: 'Contact & Help | Mudaala',
  description: 'Get help with your Mudaala account or shop, contact a seller, or reach the Mudaala team.',
}

const enquiries = [
  {
    title: 'General enquiries',
    description: 'Questions about Mudaala, partnerships or how the marketplace works.',
    email: 'info@mudaala.store',
    subject: 'General enquiry',
    action: 'Email general enquiries',
  },
  {
    title: 'Business & founder enquiries',
    description: 'Formal business correspondence and direct contact with the founder.',
    email: 'kaiso@mudaala.store',
    subject: 'Business correspondence',
    action: 'Email business enquiries',
  },
] as const

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <Link href="/" className="text-sm font-medium text-primary hover:underline">← Back to Mudaala</Link>

        <header className="mt-8 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">We're here to help</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Contact & Help</h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            Need help shopping, running your shop or getting in touch? Start here and we’ll point you to the right place.
          </p>
        </header>

        <section aria-labelledby="customer-support-title" className="mt-9 rounded-2xl border border-primary/25 bg-card p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <LifeBuoy className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Start here</p>
              <h2 id="customer-support-title" className="mt-1 text-xl font-semibold tracking-tight">Customer support</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Contact Mudaala about your account, shop setup, listings, uploads, or a problem using the platform. Our support team can help with Mudaala itself.
              </p>
              <a
                href="mailto:support@mudaala.store?subject=Mudaala%20support%20request"
                className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Mail className="size-4" aria-hidden />
                Email support
              </a>
              <p className="mt-3 break-all text-xs text-muted-foreground">support@mudaala.store</p>
            </div>
          </div>
          <div className="mt-6 rounded-xl bg-muted/55 px-4 py-3">
            <p className="text-sm font-medium">Help us understand the issue</p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Include the page or shop link, what you were trying to do and, when useful, a screenshot. Never send passwords, one-time codes or payment credentials.
            </p>
          </div>
        </section>

        <section aria-labelledby="shop-contact-title" className="mt-9 grid gap-4 sm:grid-cols-2">
          <article className="rounded-xl border bg-card p-5">
            <h2 id="shop-contact-title" className="text-base font-semibold">Question about a product or shop?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              For availability, product details, prices, collection or delivery questions, contact the seller directly from their listing or shop page using the call, WhatsApp or message options shown there.
            </p>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">The seller is responsible for their products and customer arrangements. Mudaala support is for help with the platform, not a substitute for contacting the shop.</p>
          </article>
          <article className="rounded-xl border bg-card p-5">
            <h2 className="text-base font-semibold">Need help using Mudaala?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Account access, managing your shop, editing listings, photo uploads and problems with Mudaala belong with our support team.
            </p>
            <a href="mailto:support@mudaala.store?subject=Mudaala%20support%20request" className="mt-3 inline-flex text-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary">
              support@mudaala.store
            </a>
          </article>
        </section>

        <section aria-labelledby="enquiries-title" className="mt-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Other enquiries</p>
            <h2 id="enquiries-title" className="mt-2 text-xl font-semibold tracking-tight">Reach the right team</h2>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {enquiries.map((enquiry) => (
              <article key={enquiry.email} className="flex min-w-0 flex-col rounded-xl border bg-card p-5">
                <h3 className="text-base font-semibold">{enquiry.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{enquiry.description}</p>
                <a
                  href={`mailto:${enquiry.email}?subject=${encodeURIComponent(enquiry.subject)}`}
                  className="mt-4 break-all text-sm font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
                >
                  {enquiry.email}
                </a>
                <a href={`mailto:${enquiry.email}?subject=${encodeURIComponent(enquiry.subject)}`} className="mt-3 text-sm font-semibold text-foreground hover:text-primary">
                  {enquiry.action} →
                </a>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="common-questions-title" className="mt-10">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Quick answers</p>
          <h2 id="common-questions-title" className="mt-2 text-xl font-semibold tracking-tight">Common questions</h2>
          <div className="mt-4 divide-y rounded-xl border bg-card px-4 sm:px-5">
            <details className="py-4">
              <summary className="cursor-pointer text-sm font-semibold">How do I contact a seller?</summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                Open the product or shop page and use the contact options shown by that seller. Depending on what they have enabled, you may be able to call, message or open WhatsApp.
              </p>
            </details>
            <details className="py-4">
              <summary className="cursor-pointer text-sm font-semibold">Where do I manage my shop and products?</summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                Sign in and open My Business to manage your listings and shop activity. Use Account & profile or Shop profile to update your public shop details.
              </p>
            </details>
            <details className="py-4">
              <summary className="cursor-pointer text-sm font-semibold">How do I report a problem or a suspicious listing?</summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                For an app or account problem, use the existing Report a bug / Send feedback control or contact support. To report a specific listing or shop, open its Mudaala page and use its Report this ad or Report this shop control so the report is tied to the right item.
              </p>
            </details>
          </div>
        </section>

        <section aria-labelledby="reporting-title" className="mt-10 rounded-xl border bg-muted/35 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
              <ShieldAlert className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="reporting-title" className="text-base font-semibold">Report the right kind of issue</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold">Technical problem or feedback</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Use the existing Report a bug / Send feedback control available in Mudaala. It includes the page you were on so the team can investigate.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold">A particular shop or listing</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Use Report this shop or Report this ad on that specific page. This sends the report with the relevant shop or listing reference.
                  </p>
                </div>
              </div>
              <a href="mailto:support@mudaala.store?subject=Mudaala%20support%20request" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                <MessageSquareWarning className="size-4" aria-hidden /> Contact support about a problem
              </a>
            </div>
          </div>
        </section>

        <p className="mt-8 text-sm text-muted-foreground">Looking for local products or shops? <Link href="/" className="font-medium text-primary underline underline-offset-4">Explore Mudaala</Link>.</p>
      </main>
      <SiteFooter />
    </div>
  )
}
