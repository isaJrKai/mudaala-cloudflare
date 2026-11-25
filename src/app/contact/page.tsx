import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  LifeBuoy,
  Mail,
  MessageCircle,
  ShieldAlert,
  ShoppingBag,
  Store,
} from 'lucide-react'
import { SiteFooter } from '@/components/commerce/site-footer'
import { FeedbackButton } from '@/components/commerce/feedback-button'
import { SUPPORT_EMAIL } from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Contact & Help | Mudaala',
  description: 'Find the right help for your Mudaala account, shop, a product or a safety concern.',
}

const supportEmailHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Mudaala support request')}`
const supportWhatsappNumber = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP?.replace(/\D/g, '')
const supportWhatsappHref = supportWhatsappNumber
  ? `https://wa.me/${supportWhatsappNumber}?text=${encodeURIComponent('Hello Mudaala support, I need help with…')}`
  : null

const enquiries = [
  {
    title: 'General enquiries',
    description: 'Questions about Mudaala, how the platform works or working with us.',
    email: 'info@mudaala.store',
    subject: 'General enquiry',
    action: 'Email general enquiries',
  },
  {
    title: 'Business & partnerships',
    description: 'Business proposals, partnerships and formal correspondence.',
    email: 'kaiso@mudaala.store',
    subject: 'Business and partnership enquiry',
    action: 'Email business enquiries',
  },
] as const

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border/80 bg-background">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link href="/" aria-label="Mudaala home" className="inline-flex min-w-0 items-center rounded-xl bg-[#F7F4EA] px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            <Image src="/logo.svg" alt="Mudaala" width={160} height={50} priority className="h-9 w-auto sm:h-10" />
          </Link>
          <Link href="/" className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            Explore Mudaala <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </div>
      </header>

      <main data-contact-page className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6 sm:py-10">
        <section className="relative isolate overflow-hidden rounded-3xl bg-[#0F3D2E] px-6 py-8 text-white sm:px-9 sm:py-10">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full border-[22px] border-white/[0.07] sm:-right-6 sm:-top-28 sm:size-80 sm:border-[30px]" />
          <div aria-hidden className="pointer-events-none absolute bottom-[-3.5rem] right-24 size-24 rounded-full bg-[#F3B51B]/15" />
          <div className="relative max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F3B51B]">Mudaala · Contact & help</p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">How can we help?</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-white/80 sm:text-base sm:leading-7">
              Get help with Mudaala, reach a seller or report a concern. Start with the option that best matches what you need.
            </p>
          </div>
        </section>

        <section aria-labelledby="help-paths-title" className="mt-9">
          <div className="mb-4 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Start here</p>
            <h2 id="help-paths-title" className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">Choose the right kind of help</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">You do not need to know which team to contact. Choose the situation closest to yours.</p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <article className="flex min-w-0 flex-col rounded-2xl border border-primary/35 bg-card p-5 sm:p-6">
              <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <LifeBuoy className="size-5" aria-hidden />
              </span>
              <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">Mudaala support</p>
              <h3 className="mt-1 text-lg font-semibold">Help with the platform</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">
                Sign-in, shop setup, product uploads, account access or something that is not working as expected.
              </p>
              <div className="mt-5 flex flex-col items-start gap-3">
                <FeedbackButton className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" />
                {supportWhatsappHref ? (
                  <a href={supportWhatsappHref} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary">
                    <MessageCircle className="size-4" aria-hidden /> Chat on WhatsApp <ArrowUpRight className="size-3.5" aria-hidden />
                  </a>
                ) : null}
                <a href={supportEmailHref} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary">
                  <Mail className="size-4" aria-hidden /> Email {SUPPORT_EMAIL}
                </a>
              </div>
            </article>

            <article className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 sm:p-6">
              <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-foreground">
                <ShoppingBag className="size-5" aria-hidden />
              </span>
              <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Buying locally</p>
              <h3 className="mt-1 text-lg font-semibold">Ask about a product or shop</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">
                For prices, availability, product details, collection or delivery, contact the seller directly from their listing or shop page.
              </p>
              <Link href="/" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary">
                Find a product or shop <ArrowRight className="size-4" aria-hidden />
              </Link>
            </article>

            <article className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 sm:p-6">
              <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-foreground">
                <ShieldAlert className="size-5" aria-hidden />
              </span>
              <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Trust & safety</p>
              <h3 className="mt-1 text-lg font-semibold">Report a shop or listing</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">
                Open the specific shop or listing and use its Report option. This connects your report to the right item and helps our team review it.
              </p>
              <Link href="/safety" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary">
                Read safety guidance <ArrowRight className="size-4" aria-hidden />
              </Link>
            </article>
          </div>
        </section>

        <section aria-labelledby="seller-boundary-title" className="mt-6 rounded-2xl border bg-muted/35 p-5 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
              <Store className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="seller-boundary-title" className="text-sm font-semibold">A quick note about buying from a seller</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Mudaala helps buyers discover local businesses and contact them directly. The seller manages product details, payment arrangements, delivery and fulfilment; Mudaala support can help when the platform itself is the problem.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="other-enquiries-title" className="mt-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">For other conversations</p>
            <h2 id="other-enquiries-title" className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">General and business enquiries</h2>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {enquiries.map((enquiry) => (
              <article key={enquiry.email} className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 sm:p-6">
                <h3 className="text-base font-semibold">{enquiry.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{enquiry.description}</p>
                <a href={`mailto:${enquiry.email}?subject=${encodeURIComponent(enquiry.subject)}`} className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary">
                  {enquiry.action} <ArrowUpRight className="size-4" aria-hidden />
                </a>
                <p className="mt-1 break-all text-xs text-muted-foreground">{enquiry.email}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="common-questions-title" className="mt-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Quick answers</p>
            <h2 id="common-questions-title" className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">Common questions</h2>
          </div>
          <div className="mt-4 divide-y rounded-2xl border bg-card px-5 sm:px-6">
            <details className="group py-4">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                How do I contact a seller?
                <span className="text-xl font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="max-w-3xl pb-1 pr-6 text-sm leading-6 text-muted-foreground">
                Open the product listing or shop page and use the contact options the seller has provided, such as call or WhatsApp.
              </p>
            </details>
            <details className="group border-t py-4">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                Where do I manage my shop and products?
                <span className="text-xl font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="max-w-3xl pb-1 pr-6 text-sm leading-6 text-muted-foreground">
                Sign in and open My Business to manage your products and shop activity. Use your shop profile settings to update the public details customers see.
              </p>
            </details>
            <details className="group border-t py-4">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                How do I report a suspicious shop or listing?
                <span className="text-xl font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="max-w-3xl pb-1 pr-6 text-sm leading-6 text-muted-foreground">
                Open the relevant shop or listing and choose its Report option. For a problem with your account or the app, use Report a problem above or the in-app feedback control.
              </p>
            </details>
            <details className="group border-t py-4">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                What should I include when I contact support?
                <span className="text-xl font-normal text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="max-w-3xl pb-1 pr-6 text-sm leading-6 text-muted-foreground">
                Tell us which page, shop or product is involved, what you were trying to do and what happened. The in-app report includes the page you were viewing. Never send your password, one-time code or mobile-money PIN.
              </p>
            </details>
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-[#E9B824]/50 bg-[#FBF6E8] px-5 py-5 text-[#1F3329] sm:px-6">
          <p className="text-sm font-semibold">Your safety matters.</p>
          <p className="mt-1 text-sm leading-6 text-[#46564B]">
            Mudaala will never need your password, one-time sign-in code or mobile-money PIN to help you. Keep those details private.
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}
