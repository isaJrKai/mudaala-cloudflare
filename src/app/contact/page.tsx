import type { Metadata } from 'next'
import Link from 'next/link'
import { LifeBuoy, Mail, MessageSquareWarning, ShieldAlert, Store, ShoppingBag } from 'lucide-react'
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
        <Link href="/" className="inline-flex rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4">
          ← Back to Mudaala
        </Link>

        <header className="mt-8 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">We're here to help</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Contact & Help</h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            Tell us what you need. We’ll help you reach the right person without sending you from one place to another.
          </p>
        </header>

        <nav aria-label="Choose the kind of help you need" className="mt-8 grid gap-3 sm:grid-cols-2">
          <a
            href="#seller-help"
            className="group flex min-h-28 items-start gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:p-5"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
              <ShoppingBag className="size-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">A product or a shop</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">Ask a seller about prices, availability, delivery or an order.</span>
              <span className="mt-2 inline-block text-sm font-semibold text-primary">Contact a seller <span aria-hidden>→</span></span>
            </span>
          </a>
          <a
            href="#platform-support"
            className="group flex min-h-28 items-start gap-3 rounded-2xl border border-primary/30 bg-primary/[0.035] p-4 transition-colors hover:border-primary/55 hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:p-5"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <LifeBuoy className="size-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Mudaala or your account</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">Get help with sign-in, your shop, listings, uploads or a technical issue.</span>
              <span className="mt-2 inline-block text-sm font-semibold text-primary">Contact Mudaala support <span aria-hidden>→</span></span>
            </span>
          </a>
        </nav>

        <section id="platform-support" aria-labelledby="platform-support-title" className="mt-8 scroll-mt-6 rounded-2xl border border-primary/25 bg-card p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <LifeBuoy className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Platform support</p>
              <h2 id="platform-support-title" className="mt-1 text-xl font-semibold tracking-tight">We're here to help you use Mudaala</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Contact us about your account, shop setup, listings, photo uploads or a problem using the platform. This team helps with Mudaala itself.
              </p>
              <a
                href="mailto:support@mudaala.store?subject=Mudaala%20support%20request"
                className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <Mail className="size-4" aria-hidden />
                Email support
              </a>
              <p className="mt-3 break-all text-xs text-muted-foreground">support@mudaala.store</p>
            </div>
          </div>
          <div className="mt-6 rounded-xl bg-muted/55 px-4 py-3">
            <p className="text-sm font-medium">A little detail helps us help you faster</p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Include the page or shop link and what you were trying to do. Add a screenshot when useful. Never send passwords, one-time codes or payment credentials.
            </p>
          </div>
        </section>

        <section id="seller-help" aria-labelledby="seller-help-title" className="mt-8 scroll-mt-6 rounded-2xl border bg-card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
              <Store className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="seller-help-title" className="text-base font-semibold">Questions about a product or shop?</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                For availability, product details, prices, collection or delivery, contact the seller directly from their listing or shop page using the call, WhatsApp or message options shown there.
              </p>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Sellers manage their own products and customer arrangements. Mudaala support helps with the platform, not negotiations or fulfilment between a buyer and a shop.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="enquiries-title" className="mt-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Other ways to reach us</p>
            <h2 id="enquiries-title" className="mt-2 text-xl font-semibold tracking-tight">Other enquiries</h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {enquiries.map((enquiry) => (
              <article key={enquiry.email} className="flex min-w-0 flex-col rounded-xl border bg-card p-5 transition-colors hover:border-primary/30">
                <h3 className="text-base font-semibold">{enquiry.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{enquiry.description}</p>
                <a
                  href={`mailto:${enquiry.email}?subject=${encodeURIComponent(enquiry.subject)}`}
                  className="mt-4 inline-flex min-h-10 items-center text-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  {enquiry.action} <span className="ml-1" aria-hidden>→</span>
                </a>
                <p className="mt-1 break-all text-xs text-muted-foreground">{enquiry.email}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="common-questions-title" className="mt-10">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Quick answers</p>
          <h2 id="common-questions-title" className="mt-2 text-xl font-semibold tracking-tight">Common questions</h2>
          <div className="mt-4 divide-y rounded-xl border bg-card px-4 sm:px-5">
            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                How do I contact a seller?
                <span className="text-lg font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                Open the product or shop page and use the contact options shown by that seller. Depending on what they have enabled, you may be able to call, message or open WhatsApp.
              </p>
            </details>
            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                Where do I manage my shop and products?
                <span className="text-lg font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                Sign in and open My Business to manage your listings and shop activity. Use Account & profile or Shop profile to update your public shop details.
              </p>
            </details>
            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                How do I report a problem or a suspicious listing?
                <span className="text-lg font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                For an app or account problem, use Report a bug / Send feedback in Mudaala or contact support. To report a specific listing or shop, open its page and use Report this ad or Report this shop so the report is connected to the right item.
              </p>
            </details>
          </div>
        </section>

        <section aria-labelledby="reporting-title" className="mt-8 rounded-xl border bg-muted/35 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
              <ShieldAlert className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="reporting-title" className="text-base font-semibold">Not sure where to report something?</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold">An app or account issue</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Use Report a bug / Send feedback in Mudaala. It includes the page you were on to help the team investigate.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold">A specific shop or listing</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Use Report this shop or Report this ad on that page. The report will include the relevant shop or listing reference.
                  </p>
                </div>
              </div>
              <a href="mailto:support@mudaala.store?subject=Mudaala%20support%20request" className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                <MessageSquareWarning className="size-4" aria-hidden /> Contact support about a problem
              </a>
            </div>
          </div>
        </section>

        <p className="mt-8 text-sm text-muted-foreground">Looking for local products or shops? <Link href="/" className="font-medium text-primary underline underline-offset-4 hover:text-primary/80">Explore Mudaala</Link>.</p>
      </main>
      <SiteFooter />
    </div>
  )
}
