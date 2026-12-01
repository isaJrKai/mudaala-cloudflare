import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteFooter } from '@/components/commerce/site-footer'

export const metadata: Metadata = {
  title: 'Contact | Mudaala',
  description: 'Contact Mudaala support or reach the team.',
}

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <Link href="/" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Back to market
        </Link>

        <header className="mt-8 max-w-xl">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Contact</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            For a product or shop, contact the seller from its page. For help using Mudaala, reach our team below.
          </p>
        </header>

        <section className="mt-8 border-b pb-6" aria-labelledby="support-title">
          <h2 id="support-title" className="text-base font-semibold">Platform support</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Account, shop setup, listings, uploads or technical issues.
          </p>
          <a
            href="mailto:support@mudaala.store?subject=Mudaala%20support%20request"
            className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            support@mudaala.store
          </a>
          <p className="mt-2 text-xs text-muted-foreground">
            Never send passwords, one-time codes or payment PINs.
          </p>
        </section>

        <section className="mt-6 grid gap-6 sm:grid-cols-2" aria-label="Other enquiries">
          <div>
            <h2 className="text-sm font-semibold">General enquiries</h2>
            <a href="mailto:info@mudaala.store?subject=General%20enquiry" className="mt-2 inline-flex text-sm text-primary underline-offset-4 hover:underline">
              info@mudaala.store
            </a>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Business correspondence</h2>
            <a href="mailto:kaiso@mudaala.store?subject=Business%20correspondence" className="mt-2 inline-flex text-sm text-primary underline-offset-4 hover:underline">
              kaiso@mudaala.store
            </a>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
