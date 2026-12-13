// A quiet footer: contact, Telegram, legal links, and one merchant entry point.
import Link from 'next/link'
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
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 py-4 text-sm mudaala-shell-gutter text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span className="font-display font-bold lowercase tracking-tight text-foreground">mudaala</span>
        <nav aria-label="Site links" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a
            href="https://t.me/MudaalaMerchantbot"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Contact Mudaala on Telegram"
            className="inline-flex min-h-9 items-center gap-2 rounded-full border bg-background px-3 text-xs font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <TelegramIcon className="size-4 text-[#229ED9]" />
            Telegram
          </a>
          <Link href="/contact" className="hover:text-foreground hover:underline">Contact</Link>
          <Link href="/safety" className="hover:text-foreground hover:underline">Safety</Link>
          <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
          <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
          <Link href="/business-terms" className="font-medium text-foreground/80 hover:text-foreground hover:underline">For businesses</Link>
        </nav>
      </div>
    </footer>
  )
}
