'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { PlaceholderTile } from './placeholder-tile'
import { cn } from '@/lib/utils'

type DiscoveryProductCardProps = {
  href: string
  title: string
  category: string
  placeholderTitle?: string
  photo?: string | null
  fallbackPhoto?: string | null
  details?: ReactNode
  price?: ReactNode
  meta?: ReactNode
  footer?: ReactNode
  ariaLabel?: string
  className?: string
}

/**
 * Shared presentation for public discovery cards that do not need the richer
 * ListingBlock actions (basket, favourites and exposure tracking). Keeps
 * image ratio, title rhythm, price and metadata aligned across shop catalogues,
 * collections and related-product recommendations.
 */
export function DiscoveryProductCard({
  href,
  title,
  category,
  placeholderTitle,
  photo,
  fallbackPhoto,
  details,
  price,
  meta,
  footer,
  ariaLabel,
  className,
}: DiscoveryProductCardProps) {
  return (
    <Link
      href={href}
      className={cn(
        'group block min-w-0 overflow-hidden rounded-md bg-transparent transition-colors hover:bg-secondary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
        className,
      )}
      aria-label={ariaLabel ?? `View ${title}`}
    >
      <div className="aspect-[4/3] w-full overflow-hidden rounded-md bg-secondary">
        {photo ? (
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            onError={(event) => {
              const image = event.currentTarget
              if (fallbackPhoto && image.src !== fallbackPhoto) image.src = fallbackPhoto
            }}
          />
        ) : (
          <PlaceholderTile category={placeholderTitle ? undefined : category} title={placeholderTitle} className="size-full" />
        )}
      </div>
      <div className="min-w-0 px-0.5 pb-0.5 pt-1.5">
        <h3 className="line-clamp-2 min-h-[2.35em] text-[11px] font-semibold leading-[1.2] tracking-tight sm:text-xs">
          {title}
        </h3>
        {details ? (
          <div className="mt-0.5 line-clamp-1 text-[10px] leading-tight text-muted-foreground">{details}</div>
        ) : null}
        {price ? (
          <div className="mt-1 max-w-full truncate text-[13px] font-semibold leading-tight text-foreground tabular-nums">
            {price}
          </div>
        ) : null}
        {meta ? (
          <div className="mt-0.5 line-clamp-1 text-[10px] leading-tight text-muted-foreground">{meta}</div>
        ) : null}
        {footer ? <div className="mt-1 text-[10px] text-muted-foreground">{footer}</div> : null}
      </div>
    </Link>
  )
}
