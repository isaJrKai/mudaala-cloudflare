// Site footer - the quiet bottom rail with the legal links and contact routes.
// NOT rendered by the root layout; every surface declares its own footer explicitly,
// so the app shell, public ad/shop pages and legal pages each carry exactly ONE footer.
//
// padded: inside the app shell (desktop sidebar offset + mobile bottom-nav
// clearance + sticky bottom via mt-auto). Default: full-width pages.

import Link from 'next/link'
import { copy } from '@/lib/copy'
import { cn } from '@/lib/utils'
import { TelegramIcon } from '@/components/ui/telegram-icon'

export function SiteFooter({ padded = false }: { padded?: boolean }) {
  return (
    <footer
      className={cn(
        'mt-auto border-t bg-muted/40',
        padded && 'pb-16 lg:pb-0',
      )}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-5 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p>
            <span className="font-display font-bold lowercase tracking-tight text-foreground">mudaala</span>{' '}
            {copy.app.footerLine}.
          </p>
          <p className="mt-0.5 text-xs">{copy.app.footerNote}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <a href="mailto:info@mudaala.store" className="hover:text-foreground hover:underline">
              info@mudaala.store
            </a>
            <a href="mailto:support@mudaala.store" className="hover:text-foreground hover:underline">
              support@mudaala.store
            </a>
          </p>
        </div>
        <nav aria-label="Site links" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a
            href="https://t.me/MudaalaMerchantbot"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Mudaala Telegram bot"
            title="Telegram"
            className="inline-flex size-9 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <TelegramIcon className="size-5 text-[#229ED9]" />
          </a>
          <Link href="/contact" className="font-medium text-foreground/80 hover:text-foreground hover:underline">
            Contact & help
          </Link>
          <Link href="/safety" className="hover:text-foreground hover:underline">
            Safety
          </Link>
          <Link href="/privacy" className="hover:text-foreground hover:underline">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-foreground hover:underline">
            Terms
          </Link>
          <Link href="/business-terms" className="hover:text-foreground hover:underline">
            For businesses
          </Link>
          <Link href="/mvp-terms" className="hover:text-foreground hover:underline">
            MVP programme
          </Link>
        </nav>
      </div>
    </footer>
  )
}
