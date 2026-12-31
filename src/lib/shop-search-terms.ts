/**
 * Privacy-conscious search helpers for a single shop catalogue.
 * Search phrases are normalized before aggregation; contact details and URLs
 * are discarded. No buyer, IP, visitor or session identifier is retained.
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

const EMAIL_OR_URL = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})|(?:https?:\/\/|www\.)/i
const PHONE_LIKE = /(?:^|[^\p{L}])\+?\d[\d\s().-]{6,}\d(?:$|[^\p{L}])/u

function tokens(input: string): string[] {
  const normalized = input
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
  const found = normalized.match(/[\p{L}\p{N}][\p{L}\p{N}'-]{1,31}/gu) ?? []
  return [...new Set(found.map((word) => word.replace(/^['-]+|['-]+$/g, '')).filter((word) =>
    word.length >= 2 && word.length <= 32 && !STOP_WORDS.has(word) && !/^\p{N}+$/u.test(word),
  ))]
}

/**
 * Return one bounded, normalized phrase for shop-level aggregate reporting.
 * Contact details, URLs, numeric-only searches and generic filler are omitted.
 */
export function normalizeShopSearchQuery(input: string): string | null {
  if (typeof input !== 'string') return null
  const query = input.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (query.length < 2 || query.length > 120 || EMAIL_OR_URL.test(query) || PHONE_LIKE.test(query)) return null
  const words = tokens(query)
  if (words.length === 0) return null
  return words.join(' ').slice(0, 120)
}

/**
 * Preserve the marketplace-wide word aggregation contract. Shop analytics
 * stores full phrases; marketplace analytics deliberately keeps bounded words.
 */
export function extractShopSearchTerms(input: string): string[] {
  if (typeof input !== 'string') return []
  const query = input.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (query.length < 2 || query.length > 120 || EMAIL_OR_URL.test(query) || PHONE_LIKE.test(query)) return []
  return tokens(query).slice(0, 5)
}

/** Keep matching semantics identical between the public browser and analytics. */
export function shopProductSearchableText(product: ShopSearchableProduct): string {
  return [
    product.title,
    product.place,
    product.group,
    product.brand ?? '',
    product.model ?? '',
    ...Object.entries(product.attributes ?? {}).map(([key, value]) => key + ' ' + String(value)),
  ].join(' ').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

/** Every meaningful query word must match the same product record. */
export function shopProductMatchesQuery(product: ShopSearchableProduct, query: string): boolean {
  const queryTokens = tokens(query)
  if (queryTokens.length === 0) return false
  const searchable = shopProductSearchableText(product)
  return queryTokens.every((token) => searchable.includes(token))
}

/** Number of query words present in one product; used only for alternatives. */
export function shopProductMatchScore(product: ShopSearchableProduct, query: string): number {
  const queryTokens = tokens(query)
  if (queryTokens.length === 0) return 0
  const searchable = shopProductSearchableText(product)
  return queryTokens.reduce((score, token) => score + Number(searchable.includes(token)), 0)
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
