import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteFooter } from '@/components/commerce/site-footer'

export const metadata: Metadata = {
  title: 'Contact Mudaala',
  description: 'Contact Mudaala for general enquiries, customer support and business correspondence.',
}

const contacts = [
  { title: 'General enquiries', description: 'Questions about Mudaala, our marketplace, partnerships or how the platform works.', email: 'info@mudaala.store', action: 'Email Mudaala', subject: 'General enquiry' },
  { title: 'Customer support', description: 'Need help using Mudaala, reporting a problem or resolving an account or shop issue?', email: 'support@mudaala.store', action: 'Contact support', subject: 'Mudaala support request' },
  { title: 'Business correspondence', description: 'For formal business matters and direct correspondence with the founder.', email: 'kaiso@mudaala.store', action: 'Contact the founder', subject: 'Business correspondence' },
] as const

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Link href="/" className="text-sm font-medium text-primary hover:underline">← Back to Mudaala</Link>
        <header className="mt-8 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">We're here to help</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Contact Mudaala</h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">Whether you're shopping, running a shop or exploring a partnership, reach the right Mudaala team through the addresses below.</p>
        </header>
        <section aria-label="Mudaala contact addresses" className="mt-10 grid gap-4 md:grid-cols-3">
          {contacts.map((contact) => (
            <article key={contact.email} className="flex flex-col rounded-xl border bg-card p-5">
              <h2 className="text-base font-semibold">{contact.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{contact.description}</p>
              <a href={`mailto:${contact.email}?subject=${encodeURIComponent(contact.subject)}`} className="mt-5 break-all text-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary">{contact.email}</a>
              <a href={`mailto:${contact.email}?subject=${encodeURIComponent(contact.subject)}`} className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90">{contact.action}</a>
            </article>
          ))}
        </section>
        <section id="help" className="mt-10 rounded-xl border bg-muted/35 p-5 sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Help & support</p>
          <h2 className="mt-2 text-xl font-semibold">Having trouble with Mudaala?</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">For help with your account, shop, listings or using the marketplace, email our support team. You can also use the in-app “Report a bug / Send feedback” control to report a problem from the page where it happens.</p>
          <a href="mailto:support@mudaala.store?subject=Mudaala%20help%20request" className="mt-4 inline-flex min-h-10 items-center rounded-lg border bg-background px-4 py-2 text-sm font-semibold hover:bg-accent">Email support@mudaala.store</a>
        </section>
        <p className="mt-8 text-sm text-muted-foreground">Looking for local products or shops? <Link href="/" className="font-medium text-primary underline underline-offset-4">Explore Mudaala</Link>.</p>
      </main>
      <SiteFooter />
    </div>
  )
}
