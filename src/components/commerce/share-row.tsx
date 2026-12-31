'use client'

// Compact, icon-led sharing. Every destination stays a real link/action;
// visible text is intentionally omitted in favour of recognisable symbols.
// Accessible names and native title tooltips preserve discoverability.

import { useEffect, useRef, useState } from 'react'
import { Check, Link2, Mail, Share2 } from 'lucide-react'
import { WhatsAppIcon } from '@/components/commerce/brand-icons'
import { copy } from '@/lib/copy'

interface ShareAdRowProps {
  title: string
  url: string
  priceLabel?: string | null
  label?: string
  noun?: string
  onShare?: () => void
}

const iconButtonClass = 'press inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary/55 text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

function FacebookBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] text-[#0866ff]" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M13.5 21v-8.2h2.75l.42-3.2H13.5V7.56c0-.93.26-1.56 1.6-1.56h1.7V3.14c-.3-.04-1.34-.14-2.55-.14-2.52 0-4.25 1.54-4.25 4.37V9.6H7.15v3.2H10V21h3.5Z" />
    </svg>
  )
}

function XBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[17px]" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.64 7.58H.48l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93Zm-1.29 19.5h2.04L6.48 3.24H4.29L17.61 20.65Z" />
    </svg>
  )
}

function PinterestBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] text-[#e60023]" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10.5" fill="currentColor" />
      <path d="M12.55 5.2c-3.35 0-5.05 2.4-5.05 4.4 0 1.2.46 2.27 1.45 2.67.16.07.3 0 .35-.17l.14-.56c.05-.17.03-.23-.1-.38-.29-.34-.48-.77-.48-1.38 0-1.78 1.33-3.38 3.46-3.38 1.89 0 2.93 1.16 2.93 2.71 0 2.04-.9 3.76-2.23 3.76-.74 0-1.29-.61-1.11-1.36.21-.9.62-1.87.62-2.52 0-.58-.31-1.06-.95-1.06-.75 0-1.35.78-1.35 1.83 0 .67.23 1.12.23 1.12l-.92 3.9c-.27 1.14-.04 2.54-.02 2.68.01.08.12.1.17.04.07-.09.97-1.2 1.28-2.3l.52-2.06c.26.5 1.02.94 1.83.94 2.4 0 4.03-2.19 4.03-5.12 0-2.22-1.88-4.34-4.8-4.34Z" fill="#fff" />
    </svg>
  )
}

export function ShareAdRow({ title, url, priceLabel, label = copy.listing.shareAria, noun = 'ad', onShare }: ShareAdRowProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const shareText = `Check this ${noun} on Mudaala: ${title}${priceLabel ? ` (${priceLabel})` : ''}`
  const waHref = `https://wa.me/?text=${encodeURIComponent(`${shareText}\\n${url}`)}`

  async function copyLink(track = true) {
    if (track) onShare?.()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1500)
    } catch {
      // Keep the visible URL below as a manual copy fallback.
    }
  }

  async function nativeShare() {
    onShare?.()
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({ title, text: shareText, url })
      } catch {
        // User dismissed the native share sheet.
      }
    } else {
      void copyLink(false)
    }
  }

  const hasNativeShare = typeof navigator !== 'undefined' && 'share' in navigator

  return (
    <div>
      <p className="text-sm font-semibold">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Share product">
        <a
          href={waHref}
          onClick={onShare}
          target="_blank"
          rel="noopener noreferrer"
          className={iconButtonClass}
          aria-label={`Share ${title} on WhatsApp`}
          title="WhatsApp"
        >
          <WhatsAppIcon className="size-[19px]" aria-hidden />
        </a>
        <button
          type="button"
          onClick={() => { void copyLink() }}
          className={iconButtonClass}
          aria-label={copied ? 'Product link copied' : 'Copy product link'}
          title={copied ? 'Copied' : 'Copy link'}
        >
          {copied ? <Check className="size-[18px] text-foreground" aria-hidden /> : <Link2 className="size-[18px]" aria-hidden />}
        </button>
        {hasNativeShare ? (
          <button type="button" onClick={nativeShare} className={iconButtonClass} aria-label="More share options" title="More share options">
            <Share2 className="size-[18px]" aria-hidden />
          </button>
        ) : null}
        <a
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
          onClick={onShare}
          target="_blank"
          rel="noopener noreferrer"
          className={iconButtonClass}
          aria-label={`Share ${title} on Facebook`}
          title="Facebook"
        >
          <FacebookBrandIcon />
        </a>
        <a
          href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`}
          onClick={onShare}
          target="_blank"
          rel="noopener noreferrer"
          className={iconButtonClass}
          aria-label={`Share ${title} on X`}
          title="X"
        >
          <XBrandIcon />
        </a>
        <a
          href={`https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(url)}&description=${encodeURIComponent(shareText)}`}
          onClick={onShare}
          target="_blank"
          rel="noopener noreferrer"
          className={iconButtonClass}
          aria-label={`Save ${title} on Pinterest`}
          title="Pinterest"
        >
          <PinterestBrandIcon />
        </a>
        <a
          href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareText}\\n${url}`)}`}
          onClick={onShare}
          className={iconButtonClass}
          aria-label={`Share ${title} by email`}
          title="Email"
        >
          <Mail className="size-[18px]" aria-hidden />
        </a>
        <span className="sr-only" role="status" aria-live="polite">{copied ? 'Product link copied.' : ''}</span>
      </div>
      <p className="mt-2 truncate text-xs text-muted-foreground" title={url}>
        {url}
      </p>
    </div>
  )
}
