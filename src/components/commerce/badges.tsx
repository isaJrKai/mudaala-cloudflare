'use client'

import { LISTING_TYPES_UI, STATUS_UI, type ListingStatus, type ListingType } from '@/lib/constants'
import { cn } from '@/lib/utils'

export function TypeBadge({ type, className }: { type: ListingType; className?: string }) {
  const ui = LISTING_TYPES_UI[type]
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide',
        ui.badge,
        className,
      )}
    >
      {ui.label}
    </span>
  )
}

export function StatusBadge({ status, className }: { status: ListingStatus; className?: string }) {
  if (status === 'ACTIVE') return null // Active needs no badge - it is the normal case.
  const ui = STATUS_UI[status]
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide',
        ui.badge,
        className,
      )}
    >
      {ui.label}
    </span>
  )
}

// Freshness dot: green < 24h, amber < 3 days, grey after that.
export function FreshnessDot({ refreshedAt, className }: { refreshedAt: string; className?: string }) {
  const ageHours = (Date.now() - new Date(refreshedAt).getTime()) / 3_600_000
  const color = ageHours < 24 ? 'bg-emerald-500' : ageHours < 72 ? 'bg-amber-500' : 'bg-stone-400'
  return <span className={cn('inline-block size-2 shrink-0 rounded-full', color, className)} aria-hidden />
}


/**
 * Compact Mudaala sale mark. The tote silhouette and mango awning are the
 * brand cue; keep this deliberately small so the product photo stays primary.
 */
export function SaleSticker({ percent, className }: { percent: number; className?: string }) {
  if (!Number.isFinite(percent) || percent <= 0) return null

  const safePercent = Math.min(100, Math.round(percent))
  const percentSize = safePercent >= 100 ? 16 : 21

  return (
    <span
      role="img"
      aria-label={`${safePercent}% off`}
      className={cn('pointer-events-none inline-flex shrink-0 select-none drop-shadow-sm', className)}
    >
      <svg viewBox="0 0 74 72" className="size-full overflow-visible" aria-hidden="true">
        {/* Bag handle: a small white cutline behind the forest-green stroke. */}
        <path d="M25 19v-5a12 12 0 0 1 24 0v5" fill="none" stroke="#F6F1E4" strokeWidth="8" strokeLinecap="round" />
        <path d="M25 19v-5a12 12 0 0 1 24 0v5" fill="none" stroke="#0B2E24" strokeWidth="4" strokeLinecap="round" />

        {/* Tote body with a sticker-like cream outline. */}
        <path
          d="M9 17h54v41c0 6.1-4.9 11-11 11H20C13.9 69 9 64.1 9 58V17Z"
          fill="#0B2E24"
          stroke="#F6F1E4"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />

        {/* The market awning is the unmistakable Mudaala signature. */}
        <path
          d="M7 18 13 7.5C14.2 5.3 16.4 4 19 4h34c2.6 0 4.8 1.3 6 3.5L65 18H7Z"
          fill="#E9B824"
          stroke="#F6F1E4"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M8.5 17h9v2.2a4.5 4.5 0 0 1-9 0V17Zm9 0h9v2.2a4.5 4.5 0 0 1-9 0V17Zm9 0h9v2.2a4.5 4.5 0 0 1-9 0V17Zm9 0h9v2.2a4.5 4.5 0 0 1-9 0V17Zm9 0h9v2.2a4.5 4.5 0 0 1-9 0V17Zm9 0h9v2.2a4.5 4.5 0 0 1-9 0V17Z" fill="#E9B824" />

        {/* A miniature of the original Mudaala M mark sits on the bag itself. */}
        <path
          d="M48 33 43 22 36 29 29 22 24 33c0 5 24 5 24 0Z"
          fill="none"
          stroke="#F6F1E4"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="36"
          y="55"
          fill="#FFFFFF"
          fontSize={percentSize}
          fontWeight="900"
          letterSpacing="-0.8"
          textAnchor="middle"
          fontFamily="Arial, sans-serif"
        >
          {safePercent}%
        </text>
        <text
          x="36"
          y="65"
          fill="#E9B824"
          fontSize="9"
          fontWeight="900"
          letterSpacing="0.8"
          textAnchor="middle"
          fontFamily="Arial, sans-serif"
        >
          OFF
        </text>

        {/* Tiny mango rays give the sticker the lively sale-mark character. */}
        <path d="m67 8 4-3m-2 12h4m-6 8 4 3" fill="none" stroke="#E9B824" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </span>
  )
}
