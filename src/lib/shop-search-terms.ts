/**
 * Reduce a shop search to a small set of non-identifying demand words.
 * Raw queries, buyer identifiers, IPs and visitor/session IDs are never stored.
 */
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'at', 'be', 'best', 'by', 'for', 'from', 'i',
  'in', 'is', 'it', 'me', 'my', 'need', 'of', 'on', 'or', 'please',
  'the', 'this', 'to', 'want', 'with', 'you', 'your', 'shop', 'product',
  'products', 'looking',
])

export type ShopSearchableAttributes = Record<string, string | number | boolean>

export type ShopSearchableProduct = {
  title: string
  place: string
  group: string
  brand?: string | null
  model?: string | null
  attributes?: ShopSearchableAttributes
}

/** Keep matching semantics identical between public shop search and server analytics. */
export function shopProductSearchableText(product: ShopSearchableProduct): string {
  return [
    product.title,
    product.place,
    product.group,
    product.brand ?? '',
    product.model ?? '',
    ...Object.entries(product.attributes ?? {}).map(([key, value]) => `${key} ${String(value)}`),
  ].join(' ').toLocaleLowerCase()
}

export function shopProductMatchesQuery(product: ShopSearchableProduct, query: string): boolean {
  const normalized = query.trim().toLocaleLowerCase()
  return !normalized || shopProductSearchableText(product).includes(normalized)
}

/** Convert Prisma JSON attributes to the scalar values used by shop search. */
export function shopSearchAttributes(value: unknown): ShopSearchableAttributes {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string | number | boolean] =>
      ['string', 'number', 'boolean'].includes(typeof entry[1]),
    ),
  )
}

const EMAIL_OR_URL = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})|(?:https?:\/\/|www\.)/i
const PHONE_LIKE = /(?:^|[^\p{L}])\+?\d[\d\s().-]{6,}\d(?:$|[^\p{L}])/u

/**
 * Return up to five distinct searchable words. Terms are Unicode-normalised,
 * lower-case and bounded to 32 characters. Queries resembling contact details
 * or URLs are discarded as a whole rather than partially retained.
 */
export function extractShopSearchTerms(input: string): string[] {
  if (typeof input !== 'string') return []
  const query = input.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (query.length < 2 || query.length > 120 || EMAIL_OR_URL.test(query) || PHONE_LIKE.test(query)) return []

  const terms = new Set<string>()
  for (const match of query.toLocaleLowerCase().matchAll(/[\p{L}\p{N}][\p{L}\p{N}'-]{1,31}/gu)) {
    const term = match[0].replace(/^['-]+|['-]+$/g, '')
    if (term.length < 2 || term.length > 32 || STOP_WORDS.has(term) || /^\p{N}+$/u.test(term)) continue
    terms.add(term)
    if (terms.size >= 5) break
  }
  return [...terms]
}
