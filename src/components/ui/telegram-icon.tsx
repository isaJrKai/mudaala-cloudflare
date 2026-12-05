import type { SVGProps } from 'react'

/** Official Telegram paper-plane mark, kept separate from Mudaala's own brand mark. */
export function TelegramIcon({ className = 'size-4', ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true" focusable="false" {...props}>
      <path d="M21.9 2.6 18.6 21c-.2 1.3-1 1.6-2 .9l-5.5-4.1-2.7 2.6c-.3.3-.6.6-1.2.6l.4-5.6L17.8 6c.4-.4-.1-.6-.6-.2L5.1 13.5l-5.3-1.7c-1.2-.4-1.2-1.2.3-1.8L20.5 1.7c1-.4 1.8.2 1.4.9Z" />
    </svg>
  )
}
