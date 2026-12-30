// Mudaala - display formatting helpers (client-safe).

import { currencyDef, unitLabel } from './constants'

// Price in the listing's currency. UGX is zero-decimal in everyday trade -
// never render "USh 1,500.00"; the shape keeps decimals possible for any
// future market that needs them.
export function formatPrice(
  price: number | null | undefined,
  unit?: string | null,
  currency: string = 'UGX',
): string {
  if (price === null || price === undefined) return 'Ask seller'
  const def = currencyDef(currency)
  const amount = new Intl.NumberFormat('en', {
    maximumFractionDigits: def.zeroDecimal ? 0 : 2,
  }).format(price)
  const unitName = unit ? unitLabel(unit) : null
  return unitName ? `${def.symbol} ${amount} / ${unitName}` : `${def.symbol} ${amount}`
}

export function formatQuantity(quantity: number | null | undefined, unit?: string | null): string | null {
  if (quantity === null || quantity === undefined || !unit) return null
  const amount = new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(quantity)
  const label = unitLabel(unit)
  const irregular: Record<string,string> = {kg:'kg',ml:'ml',dozen:'dozen',head:'head',foot:'feet','square metre':'square metres','cubic metre':'cubic metres'}
  const plural = irregular[label.toLowerCase()]
    ?? (/(s|x|z|ch|sh)$/.test(label) ? `${label}es` : /[^aeiou]y$/i.test(label) ? `${label.slice(0,-1)}ies` : `${label}s`)
  return `${amount} ${quantity===1?label:plural}`
}

export function formatPhonePretty(phone: string): string {
  // +256 772 123 456 → "+256 772 123 456"
  const match = /^\+(\d{3})(\d{3})(\d{3})(\d{3})$/.exec(phone)
  if (match) return `+${match[1]} ${match[2]} ${match[3]} ${match[4]}`
  return phone
}

export function formatDateTime(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleString('en', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function timeAgo(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`
  const months = Math.floor(days / 30)
  return `${months} ${months === 1 ? 'month' : 'months'} ago`
}

function daysLeft(expiresAt: string | Date): number {
  const d = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
}

export function expiryLabel(expiresAt: string | Date): string {
  const left = daysLeft(expiresAt)
  if (left <= 0) return 'Expired'
  if (left === 1) return 'Expires tomorrow'
  return `${left} days left`
}

export function telLink(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

// Open the seller's deliberately approximate shop pin when one was shared;
// otherwise fall back to the listing's named area. BusinessProfile coordinates
// are rounded before storage, so this link never exposes a precise home address.
export function mapsSearchUrl(parts: {
  area?: string | null
  county: string
  country?: string | null
  lat?: number | null
  lng?: number | null
}): string {
  const hasShopPin =
    typeof parts.lat === 'number' &&
    Number.isFinite(parts.lat) &&
    typeof parts.lng === 'number' &&
    Number.isFinite(parts.lng)

  const query = hasShopPin
    ? `${parts.lat},${parts.lng}`
    : [parts.area, parts.county, parts.country].filter(Boolean).join(', ')

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

// Shop-name comparison key shared by the server (check-name API) and the
// client (collision suffix on browse cards). Two names "match" when they are
// the same after case-folding and whitespace collapse - that is the pair a
// buyer could confuse.
export function normalizeShopName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim()
}

// Shop-code canonicalizer, shared by the server (lookup API) and the client
// (browse search detection). Buyers punch in a code like a mobile-money till
// number - forgiving about case, spaces and dashes ("md 2623", "MD-2623",
// "md2623" all work). MU- is accepted as a customer-facing shorthand, and DK-
// remains supported for older posters; all aliases resolve to the canonical
// stored MD- code. The digits ARE the identity, so a mistyped number never
// lands on a stranger's shop. Lives in format.ts because the client imports
// it and format.ts must stay server-free.
export function normalizeShopCode(raw: string): string | null {
  const compact = raw.replace(/[\s-]+/g, '').toUpperCase()
  const match = /^(?:DK|MD|MU)(\d{4})$/.exec(compact)
  return match ? `MD-${match[1]}` : null
}
