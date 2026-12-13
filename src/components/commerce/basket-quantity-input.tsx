'use client'

import { useEffect, useRef, useState } from 'react'
import { isQuantityAllowedForUnit, quantityStepForUnit } from '@/lib/quantity-policy'

type Props = {
  value: number
  title: string
  unit: string | null
  onCommit: (value: number) => void
  compact?: boolean
}

/** Accessible numeric quantity editor that respects the item's selling unit. */
export function BasketQuantityInput({ value, title, unit, onCommit, compact = false }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const previousValue = useRef<number | null>(null)
  const [draft, setDraft] = useState<{ baseValue: number; text: string }>({ baseValue: value, text: String(value) })
  const step = quantityStepForUnit(unit)
  const displayedDraft = draft.baseValue === value ? draft.text : String(value)

  useEffect(() => {
    const previous = previousValue.current
    previousValue.current = value
    if (previous === null || previous === value) return
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    inputRef.current?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.5 }, { transform: 'scale(1)' }],
      { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    )
  }, [value])

  function commit() {
    const next = Number(displayedDraft)
    if (Number.isFinite(next) && next > 0 && next <= 99 && isQuantityAllowedForUnit(next, unit)) {
      onCommit(next)
      return
    }
    setDraft({ baseValue: value, text: String(value) })
  }

  return (
    <input
      ref={inputRef}
      type="number"
      min={step}
      max={99}
      step={step}
      inputMode="decimal"
      value={displayedDraft}
      onChange={(event) => setDraft({ baseValue: value, text: event.target.value })}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') setDraft({ baseValue: value, text: String(value) })
      }}
      aria-label={`Quantity of ${title}`}
      title={unit ? `Quantity in ${unit}` : 'Whole quantity'}
      className={compact
        ? 'h-7 w-14 rounded-md border bg-background px-1 text-center text-xs font-semibold tabular-nums'
        : 'h-8 w-16 rounded-md border bg-background px-1 text-center text-sm font-semibold tabular-nums'}
    />
  )
}
