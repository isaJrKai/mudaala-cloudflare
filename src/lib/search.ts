// Customer-friendly product search helpers.
// Location names are the values already used by Mudaala seller profiles and listings.
import { COUNTIES } from './constants'
// Keep matching deterministic, inexpensive, and shared by browse + saved searches.

export interface SearchTermGroup {
  /** Equivalent words/phrases that can satisfy one part of the customer's query. */
  terms: string[]
  /** Category keys that represent the product intent, even when the listing title omits it. */
  categories: string[]
}

interface SearchConcept {
  terms: string[]
  categories: string[]
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

// Start with everyday language customers actually use. These are search-time
// synonyms only: they do not rewrite seller listings or their chosen categories.
const CONCEPTS: SearchConcept[] = [
  { terms: ['perfume', 'perfum', 'perfumes', 'fragrance', 'fragrances', 'cologne', 'colone', 'colognes', 'body spray', 'body sprays', 'aftershave', 'aftershaves', 'scent', 'scents'], categories: ['beauty-personal-care'] },
  { terms: ['beauty', 'beauty personal care', 'beauty essentials', 'personal care essentials', 'cosmetic', 'cosmetics', 'makeup', 'make up', 'lipstick', 'skincare', 'skin care', 'lotion', 'deodorant', 'shampoo', 'conditioner', 'hair oil', 'wig', 'wigs'], categories: ['beauty-personal-care'] },
  { terms: ['essimu', 'phone', 'phones', 'mobile', 'mobiles', 'smartphone', 'smartphones', 'iphone', 'iphones', 'samsung', 'tecno', 'itel', 'infinix', 'android'], categories: ['electronics'] },
  { terms: ['charger', 'chargers', 'earphone', 'earphones', 'headphone', 'headphones', 'laptop', 'laptops', 'television', 'tv', 'radio', 'solar panel', 'solar panels'], categories: ['electronics'] },
  { terms: ['engatto', 'shoe', 'shoes', 'sneaker', 'sneakers', 'trainer', 'trainers', 'sandal', 'sandals', 'slipper', 'slippers', 'boot', 'boots', 'heel', 'heels'], categories: ['textiles-clothing'] },
  { terms: ['clothes', 'clothing', 'shirt', 'shirts', 'trousers', 'jeans', 'dress', 'dresses', 'skirt', 'skirts', 'jacket', 'jackets', 'tshirt', 't shirts', 'second hand', 'used clothes'], categories: ['textiles-clothing'] },
  { terms: ['household essentials', 'home essentials', 'blanket', 'blankets', 'duvet', 'duvets', 'bedsheet', 'bedsheets', 'bed sheet', 'bed sheets', 'pillow', 'pillows', 'mattress', 'mattresses', 'sofa', 'sofas', 'furniture'], categories: ['home-kitchen', 'home-decor'] },
  { terms: ['home decor', 'home décor', 'decor', 'decoration', 'decorations', 'interior decor', 'interior decoration', 'curtain', 'curtains', 'rug', 'rugs', 'carpet', 'carpets', 'cushion', 'cushions', 'vase', 'vases', 'wall art', 'decorative pieces', 'ornament', 'ornaments', 'centerpiece', 'centerpieces', 'boho decor', 'macrame', 'macramé'], categories: ['home-decor'] },
  { terms: ['art', 'arts', 'craft', 'crafts', 'handmade', 'handmade gifts', 'handcrafted', 'beadwork', 'beaded', 'crochet', 'knitting', 'woven crafts', 'woven basket', 'woven baskets', 'pottery', 'ceramics', 'sculpture', 'sculptures', 'painting', 'paintings', 'craft supplies', 'artwork', 'artworks'], categories: ['arts-crafts'] },
  { terms: ['cooker', 'cookers', 'saucepan', 'saucepans', 'pot', 'pots', 'pan', 'pans', 'plate', 'plates', 'cup', 'cups', 'kettle', 'kettles', 'gas cylinder', 'gas cylinders'], categories: ['home-kitchen'] },
  { terms: ['amatooke', 'matooke', 'matoke', 'banana', 'bananas', 'cassava', 'sweet potato', 'sweet potatoes', 'tomato', 'tomatoes', 'onion', 'onions', 'vegetable', 'vegetables', 'maize', 'beans', 'eggs'], categories: ['farm-produce'] },
  { terms: ['food essentials', 'grocery essentials', 'rice', 'flour', 'sugar', 'cooking oil', 'salt', 'bread', 'milk', 'posho', 'wheat flour', 'tea', 'coffee', 'spice', 'spices', 'groceries', 'food', 'maize meal', 'maize flour', 'cornmeal', 'ugali', 'fresh milk', 'sour milk', 'yogurt', 'yoghurt', 'juice', 'bottled water', 'water', 'soda', 'soft drinks'], categories: ['food-groceries'] },
  { terms: ['cement', 'timber', 'steel', 'iron sheets', 'roofing', 'nail', 'nails', 'paint', 'tiles', 'brick', 'bricks', 'plumbing'], categories: ['hardware-building'] },
  { terms: ['copper', 'brass', 'aluminium', 'aluminum', 'scrap metal', 'plastic bottles', 'cartons', 'recyclables'], categories: ['scrap-recyclables'] },
  { terms: ['charcoal', 'charcol', 'firewood', 'briquettes', 'cooking fuel'], categories: ['other'] },
  // Common Ugandan market names and everyday synonyms. These are search-time
  // equivalents only; seller-entered titles and taxonomy values are unchanged.
  { terms: ['dodo', 'amaranth', 'amaranth greens', 'african spinach'], categories: ['farm-produce'] },
  { terms: ['nakati', 'african nightshade', 'nightshade greens'], categories: ['farm-produce'] },
  { terms: ['sukuma wiki', 'collard greens', 'kale'], categories: ['farm-produce'] },
  { terms: ['groundnut', 'groundnuts', 'ground nut', 'ground nuts', 'peanut', 'peanuts', 'gnuts', 'g nuts'], categories: ['farm-produce'] },
  { terms: ['simsim', 'sesame', 'sesame seeds'], categories: ['farm-produce'] },
  { terms: ['irish potato', 'irish potatoes', 'potato', 'potatoes'], categories: ['farm-produce'] },
]

const GENDER_TERMS: Record<string, string[]> = {
  men: ['men', 'mens', 'male', 'gents', 'gentlemen'],
  mens: ['men', 'mens', 'male', 'gents', 'gentlemen'],
  male: ['men', 'mens', 'male', 'gents', 'gentlemen'],
  gents: ['men', 'mens', 'male', 'gents', 'gentlemen'],
  women: ['women', 'womens', 'female', 'ladies', 'lady'],
  womens: ['women', 'womens', 'female', 'ladies', 'lady'],
  female: ['women', 'womens', 'female', 'ladies', 'lady'],
  ladies: ['women', 'womens', 'female', 'ladies', 'lady'],
}

export interface SearchLocationIntent {
  label: string
  area?: string
  county?: string
  matchAny?: boolean
}

const KAMPALA_AREAS = [
  'Ntinda', 'Bukoto', 'Nakasero', 'Kisenyi', 'Owino', 'Kalerwe', 'Bwaise',
  'Wandegeya', 'Bugolobi', 'Kololo', 'Muyenga', 'Nakawa', 'Mengo', 'Kibuli',
  'Kabalagala', 'Ggaba', 'Munyonyo',
] as const

const WAKISO_AREAS = ['Nansana', 'Kira', 'Kajjansi', 'Kasangati', 'Matugga'] as const

const LOCATION_ALIASES: SearchLocationIntent[] = [
  ...COUNTIES.filter((value) => value !== 'Other').map((value) => ({ label: value, county: value })),
  { label: 'Kamuli', area: 'Kamuli', county: 'Kamuli', matchAny: true },
  ...KAMPALA_AREAS.map((area) => ({ label: area, area, county: 'Kampala' })),
  ...WAKISO_AREAS.map((area) => ({ label: area, area, county: 'Wakiso' })),
]

const LOCATION_PREPOSITIONS = ['in', 'near', 'around', 'from', 'at'] as const

/**
 * Extract only recognised Uganda market locations from a trailing phrase.
 * This deliberately avoids treating arbitrary words such as "floral" in
 * "dress in floral print" as a place. Unknown places remain ordinary search
 * text until they are added to the shared location vocabulary.
 */
export function parseLocationIntent(query: string): { text: string; location: SearchLocationIntent | null } {
  const normalized = normalizeSearchText(query)
  if (!normalized) return { text: '', location: null }

  const aliases = [...LOCATION_ALIASES].sort(
    (a, b) => normalizeSearchText(b.label).length - normalizeSearchText(a.label).length,
  )
  for (const location of aliases) {
    const label = normalizeSearchText(location.label)
    for (const preposition of LOCATION_PREPOSITIONS) {
      const suffix = `${preposition} ${label}`
      if (normalized === suffix) return { text: '', location }
      if (normalized.endsWith(` ${suffix}`)) {
        let text = normalized.slice(0, -suffix.length).trim()
        // In the Shops Browse scope, "shops in Ntinda" is a directory request,
        // not a shop whose name literally contains the word "shops".
        if (text === 'shop' || text === 'shops') text = ''
        return { text, location }
      }
    }
  }

  return { text: normalized, location: null }
}

function includesPhrase(haystack: string, phrase: string): boolean {
  return (' ' + haystack + ' ').includes(' ' + normalizeSearchText(phrase) + ' ')
}

/** True when a public seller/listing location satisfies an explicitly named place. */
export function matchesSearchLocation(
  value: { area?: string | null; county?: string | null },
  location: SearchLocationIntent,
): boolean {
  const area = normalizeSearchText(value.area ?? '')
  const county = normalizeSearchText(value.county ?? '')
  const areaMatches = Boolean(location.area && includesPhrase(area, location.area))
  const countyMatches = Boolean(location.county && includesPhrase(county, location.county))
  if (location.matchAny) return areaMatches || countyMatches
  if (location.area && !areaMatches) return false
  if (location.county && !countyMatches) return false
  return areaMatches || countyMatches
}

/**
 * Score a shop-name candidate when a buyer adds product words to a known shop.
 * Exact/full-name matches rank first; for 3+ meaningful tokens, a majority
 * match allows "Maama Jona milk" to still find "Maama Jona".
 */
export function scoreShopNameMatch(shopName: string, query: string): number | null {
  const name = normalizeSearchText(shopName)
  const needle = normalizeSearchText(query)
  if (!name || !needle) return null
  if (name === needle) return 10_000
  if (name.startsWith(needle)) return 9_000
  if (name.includes(needle)) return 8_000

  const ignored = new Set(['a', 'an', 'and', 'at', 'for', 'from', 'in', 'near', 'of', 'the', 'to', 'around', 'shop', 'shops', 'find'])
  const tokens = [...new Set(needle.split(' ').filter((token) => token.length >= 2 && !ignored.has(token)))]
  if (tokens.length === 0) return null
  const matched = tokens.filter((token) => name.includes(token)).length
  const minimumMatches = tokens.length >= 3 ? Math.max(2, Math.ceil(tokens.length * 0.6)) : tokens.length
  if (matched < minimumMatches) return null
  return matched * 1_000 - (tokens.length - matched) * 100 + Math.min(name.length, 99)
}

/**
 * Flatten validated scalar product attributes into bounded search text.
 * Nested objects and arrays are ignored so arbitrary JSON cannot create an
 * unbounded search payload. Keys are split from camelCase for natural queries.
 */
export function getSearchableAttributeValues(attributes: unknown): string[] {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return []

  return Object.entries(attributes as Record<string, unknown>)
    .slice(0, 32)
    .flatMap(([rawKey, value]) => {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return []
      const key = rawKey.replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().slice(0, 64)
      const text = String(value).trim().slice(0, 120)
      return key && text ? [`${key} ${text}`] : []
    })
}

export interface ParsedSearchIntent {
  text: string
  minPrice?: number
  maxPrice?: number
  sort?: 'price_asc' | 'price_desc'
}

/**
 * Extract simple price constraints from natural-language searches without
 * guessing at bare numbers. "perfume under UGX 50k" becomes product intent
 * "perfume" plus maxPrice=50000; "between 20k and 40k" becomes a range.
 */
export function parseSearchIntent(query: string): ParsedSearchIntent {
  let text = query
  let minPrice: number | undefined
  let maxPrice: number | undefined
  let sort: 'price_asc' | 'price_desc' | undefined
  const amount = '(?:(?:UGX|USh|Shs?)\\s*)?([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(k|m)?(?:\\s*(?:UGX|USh|Shs?))?'
  const parseAmount = (raw: string, unit?: string) => {
    const value = Number(raw.replace(/,/g, ''))
    if (!Number.isFinite(value) || value < 0) return undefined
    return Math.round(value * (unit?.toLowerCase() === 'm' ? 1_000_000 : unit?.toLowerCase() === 'k' ? 1_000 : 1))
  }

  const range = new RegExp('\\bbetween\\s+' + amount + '\\s+and\\s+' + amount + '\\b', 'i').exec(text)
  if (range) {
    const first = parseAmount(range[1]!, range[2])
    const second = parseAmount(range[3]!, range[4])
    if (first !== undefined && second !== undefined) {
      minPrice = Math.min(first, second)
      maxPrice = Math.max(first, second)
      text = text.replace(range[0], ' ')
    }
  }

  if (minPrice === undefined && maxPrice === undefined) {
    const upper = new RegExp('\\b(?:under|below|less than|up to|at most|max(?:imum)?)\\s*' + amount, 'i').exec(text)
    if (upper) {
      const value = parseAmount(upper[1]!, upper[2])
      if (value !== undefined) {
        maxPrice = value
        text = text.replace(upper[0], ' ')
      }
    }
    const lower = new RegExp('\\b(?:over|above|more than|at least|min(?:imum)?)\\s*' + amount, 'i').exec(text)
    if (lower) {
      const value = parseAmount(lower[1]!, lower[2])
      if (value !== undefined) {
        minPrice = value
        text = text.replace(lower[0], ' ')
      }
    }
  }

  if (/\b(?:cheap|cheaper|cheapest|affordable|inexpensive|budget(?:[- ]friendly)?|lowest price|low price)\b/i.test(text)) sort = 'price_asc'
  else if (/\b(?:expensive|premium|high[- ]end|highest price|top price)\b/i.test(text)) sort = 'price_desc'

  text = text
    .replace(/\b(?:cheap|cheaper|cheapest|affordable|inexpensive|budget(?:[- ]friendly)?|lowest price|low price|expensive|premium|high[- ]end|highest price|top price)\b/gi, ' ')
    .replace(/\b(?:price|prices|cost|costs|ugx|ush|shs?|shillings?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return {
    text,
    ...(minPrice !== undefined ? { minPrice } : {}),
    ...(maxPrice !== undefined ? { maxPrice } : {}),
    ...(sort ? { sort } : {}),
  }
}

export function getSearchTermGroups(query: string): SearchTermGroup[] {
  const intent = parseSearchIntent(query)
  const normalized = normalizeSearchText(intent.text)
  if (!normalized) {
    if (intent.minPrice !== undefined || intent.maxPrice !== undefined || intent.sort) return []
    return [{ terms: [query.trim()], categories: [] }]
  }

  // "Essentials" on its own is deliberately broad. Let buyers discover a few
  // everyday aisles instead of guessing one category for them.
  if (['essential', 'essentials', 'essential items', 'daily essentials', 'everyday essentials'].includes(normalized)) {
    return [{
      terms: ['essential', 'essentials', 'essential items', 'daily essentials', 'everyday essentials'],
      categories: ['home-kitchen', 'beauty-personal-care', 'food-groceries', 'textiles-clothing'],
    }]
  }

  const tokens = normalized.split(' ').filter((token) => ![
    'a', 'an', 'and', 'around', 'best', 'buy', 'find', 'for', 'get', 'good', 'great',
    'i', 'in', 'item', 'items', 'look', 'looking', 'me', 'my', 'need', 'of',
    'nice', 'on', 'please', 'product', 'products', 'search', 'searching', 'show', 'the',
    'to', 'want', 'with', 'near',
  ].includes(token))
  if (!tokens.length) {
    if (intent.minPrice !== undefined || intent.maxPrice !== undefined || intent.sort) return []
    return [{ terms: [normalized], categories: [] }]
  }

  const matchedConcepts = CONCEPTS.filter((concept) => concept.terms.some((term) => includesPhrase(normalized, term)))
  // Category fallback is helpful for one clear intent ("perfume" → beauty),
  // but must not make a multi-product query like "phone charger" match every
  // item in Electronics merely because both words share that category.
  const allowCategoryFallback = matchedConcepts.length === 1
  return tokens.map((token) => {
    const terms = new Set<string>([token])
    // Cheap plural/singular tolerance for ordinary English terms.
    if (token.length > 4 && token.endsWith('ies')) terms.add(token.slice(0, -3) + 'y')
    else if (token.length > 4 && token.endsWith('s')) terms.add(token.slice(0, -1))
    else if (token.length > 3) terms.add(token + 's')
    for (const synonym of GENDER_TERMS[token] ?? []) terms.add(synonym)

    const categories = new Set<string>()
    for (const concept of matchedConcepts) {
      const matchedTerms = concept.terms.filter((term) => includesPhrase(normalized, term))
      const matchedTokens = new Set(matchedTerms.flatMap((term) => normalizeSearchText(term).split(' ')))
      if (!matchedTokens.has(token)) continue
      concept.terms.forEach((term) => terms.add(normalizeSearchText(term)))
      if (allowCategoryFallback) concept.categories.forEach((category) => categories.add(category))
    }
    return { terms: [...terms], categories: [...categories] }
  })
}

export function searchTextMatchesGroup(group: SearchTermGroup, values: Array<string | null | undefined>, category?: string | null): boolean {
  if (group.categories.some((key) => key === category)) return true
  const normalizedValues = values.filter((value): value is string => Boolean(value)).map(normalizeSearchText)
  return group.terms.some((term) => {
    const normalizedTerm = normalizeSearchText(term)
    return normalizedTerm.length > 0 && normalizedValues.some((value) => value.includes(normalizedTerm))
  })
}

export function scoreListingSearch(input: {
  title: string
  description?: string | null
  category?: string | null
  area?: string | null
  county?: string | null
  brand?: string | null
  model?: string | null
  attributes?: unknown
}, query: string): number {
  const parsed = parseSearchIntent(query)
  const normalizedQuery = normalizeSearchText(parsed.text)
  const title = normalizeSearchText(input.title)
  const description = normalizeSearchText(input.description ?? '')
  const category = normalizeSearchText(input.category ?? '')
  const location = normalizeSearchText([input.area, input.county].filter(Boolean).join(' '))
  const brandModel = normalizeSearchText([input.brand, input.model].filter(Boolean).join(' '))
  const attributes = normalizeSearchText(getSearchableAttributeValues(input.attributes).join(' '))
  let score = !normalizedQuery ? 0 : title === normalizedQuery ? 1000 : title.startsWith(normalizedQuery) ? 600 : title.includes(normalizedQuery) ? 400 : 0
  for (const group of getSearchTermGroups(query)) {
    if (group.terms.some((term) => title.includes(normalizeSearchText(term)))) score += 40
    else if (group.terms.some((term) => brandModel.includes(normalizeSearchText(term)))) score += 55
    else if (group.terms.some((term) => attributes.includes(normalizeSearchText(term)))) score += 36
    else if (group.categories.some((key) => key === input.category) || group.terms.some((term) => category.includes(normalizeSearchText(term)))) score += 24
    else if (group.terms.some((term) => description.includes(normalizeSearchText(term)))) score += 18
    else if (group.terms.some((term) => location.includes(normalizeSearchText(term)))) score += 3
  }
  return score
}

/**
 * Add bounded shop variety to ranked search results.
 * At each position, prefer a shop not seen in the previous two results when
 * its next result is within three places. This preserves each shop's internal
 * relevance order and prevents a distant, weaker match from jumping the queue.
 * A linked index avoids repeated array splices on the bounded candidate set.
 */
export function diversifySearchResultsBySeller<T>(
  items: readonly T[],
  getSellerId: (item: T) => string,
): T[] {
  if (items.length < 2) return [...items]

  const next = Array.from({ length: items.length }, (_, index) =>
    index + 1 < items.length ? index + 1 : -1,
  )
  const diversified: T[] = []
  let head = 0
  const maxLookahead = 3
  const recentShopWindow = 2

  while (head !== -1) {
    const recentShops = new Set(
      diversified.slice(-recentShopWindow).map(getSellerId),
    )
    let previous = -1
    let cursor = head
    let selected = head
    let selectedPrevious = -1

    for (let offset = 0; cursor !== -1 && offset <= maxLookahead; offset += 1) {
      if (!recentShops.has(getSellerId(items[cursor]!))) {
        selected = cursor
        selectedPrevious = previous
        break
      }
      previous = cursor
      cursor = next[cursor]!
    }

    const afterSelected = next[selected]!
    if (selectedPrevious === -1) head = afterSelected
    else next[selectedPrevious] = afterSelected
    diversified.push(items[selected]!)
  }

  return diversified
}
, 'i')
    const match = pattern.exec(normalized)
    if (!match) continue
    return { text: normalized.slice(0, match.index).trim(), location }
  }

  return { text: normalized, location: null }
}

/** True when a public seller/listing location satisfies an explicitly named place. */
export function matchesSearchLocation(
  value: { area?: string | null; county?: string | null },
  location: SearchLocationIntent,
): boolean {
  const area = normalizeSearchText(value.area ?? '')
  const county = normalizeSearchText(value.county ?? '')
  if (location.area && !includesPhrase(area, location.area)) return false
  if (location.county && !includesPhrase(county, location.county)) return false
  return Boolean(location.area || location.county)
}

/**
 * Score a shop-name candidate when a buyer adds product words to a known shop.
 * Exact/full-name matches rank first; for 3+ tokens, a majority match allows
 * "Maama Jona milk" to still find "Maama Jona" without making one shared word
 * sufficient to match an unrelated shop.
 */
export function scoreShopNameMatch(shopName: string, query: string): number | null {
  const name = normalizeSearchText(shopName)
  const needle = normalizeSearchText(query)
  if (!name || !needle) return null
  if (name === needle) return 10_000
  if (name.startsWith(needle)) return 9_000
  if (name.includes(needle)) return 8_000

  const tokens = [...new Set(needle.split(' ').filter((token) => token.length >= 2))]
  if (tokens.length === 0) return null
  const matched = tokens.filter((token) => name.includes(token)).length
  const minimumMatches = tokens.length >= 3 ? Math.max(2, Math.ceil(tokens.length * 0.6)) : tokens.length
  if (matched < minimumMatches) return null
  return matched * 1_000 - (tokens.length - matched) * 100 + Math.min(name.length, 99)
}

function includesPhrase(haystack: string, phrase: string): boolean {
  return (' ' + haystack + ' ').includes(' ' + normalizeSearchText(phrase) + ' ')
}

/**
 * Flatten validated scalar product attributes into bounded search text.
 * Nested objects and arrays are ignored so arbitrary JSON cannot create an
 * unbounded search payload. Keys are split from camelCase for natural queries.
 */
export function getSearchableAttributeValues(attributes: unknown): string[] {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return []

  return Object.entries(attributes as Record<string, unknown>)
    .slice(0, 32)
    .flatMap(([rawKey, value]) => {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return []
      const key = rawKey.replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().slice(0, 64)
      const text = String(value).trim().slice(0, 120)
      return key && text ? [`${key} ${text}`] : []
    })
}

export interface ParsedSearchIntent {
  text: string
  minPrice?: number
  maxPrice?: number
  sort?: 'price_asc' | 'price_desc'
}

/**
 * Extract simple price constraints from natural-language searches without
 * guessing at bare numbers. "perfume under UGX 50k" becomes product intent
 * "perfume" plus maxPrice=50000; "between 20k and 40k" becomes a range.
 */
export function parseSearchIntent(query: string): ParsedSearchIntent {
  let text = query
  let minPrice: number | undefined
  let maxPrice: number | undefined
  let sort: 'price_asc' | 'price_desc' | undefined
  const amount = '(?:(?:UGX|USh|Shs?)\\s*)?([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(k|m)?(?:\\s*(?:UGX|USh|Shs?))?'
  const parseAmount = (raw: string, unit?: string) => {
    const value = Number(raw.replace(/,/g, ''))
    if (!Number.isFinite(value) || value < 0) return undefined
    return Math.round(value * (unit?.toLowerCase() === 'm' ? 1_000_000 : unit?.toLowerCase() === 'k' ? 1_000 : 1))
  }

  const range = new RegExp('\\bbetween\\s+' + amount + '\\s+and\\s+' + amount + '\\b', 'i').exec(text)
  if (range) {
    const first = parseAmount(range[1]!, range[2])
    const second = parseAmount(range[3]!, range[4])
    if (first !== undefined && second !== undefined) {
      minPrice = Math.min(first, second)
      maxPrice = Math.max(first, second)
      text = text.replace(range[0], ' ')
    }
  }

  if (minPrice === undefined && maxPrice === undefined) {
    const upper = new RegExp('\\b(?:under|below|less than|up to|at most|max(?:imum)?)\\s*' + amount, 'i').exec(text)
    if (upper) {
      const value = parseAmount(upper[1]!, upper[2])
      if (value !== undefined) {
        maxPrice = value
        text = text.replace(upper[0], ' ')
      }
    }
    const lower = new RegExp('\\b(?:over|above|more than|at least|min(?:imum)?)\\s*' + amount, 'i').exec(text)
    if (lower) {
      const value = parseAmount(lower[1]!, lower[2])
      if (value !== undefined) {
        minPrice = value
        text = text.replace(lower[0], ' ')
      }
    }
  }

  if (/\b(?:cheap|cheaper|cheapest|affordable|inexpensive|budget(?:[- ]friendly)?|lowest price|low price)\b/i.test(text)) sort = 'price_asc'
  else if (/\b(?:expensive|premium|high[- ]end|highest price|top price)\b/i.test(text)) sort = 'price_desc'

  text = text
    .replace(/\b(?:cheap|cheaper|cheapest|affordable|inexpensive|budget(?:[- ]friendly)?|lowest price|low price|expensive|premium|high[- ]end|highest price|top price)\b/gi, ' ')
    .replace(/\b(?:price|prices|cost|costs|ugx|ush|shs?|shillings?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return {
    text,
    ...(minPrice !== undefined ? { minPrice } : {}),
    ...(maxPrice !== undefined ? { maxPrice } : {}),
    ...(sort ? { sort } : {}),
  }
}

export function getSearchTermGroups(query: string): SearchTermGroup[] {
  const intent = parseSearchIntent(query)
  const normalized = normalizeSearchText(intent.text)
  if (!normalized) {
    if (intent.minPrice !== undefined || intent.maxPrice !== undefined || intent.sort) return []
    return [{ terms: [query.trim()], categories: [] }]
  }

  // "Essentials" on its own is deliberately broad. Let buyers discover a few
  // everyday aisles instead of guessing one category for them.
  if (['essential', 'essentials', 'essential items', 'daily essentials', 'everyday essentials'].includes(normalized)) {
    return [{
      terms: ['essential', 'essentials', 'essential items', 'daily essentials', 'everyday essentials'],
      categories: ['home-kitchen', 'beauty-personal-care', 'food-groceries', 'textiles-clothing'],
    }]
  }

  const tokens = normalized.split(' ').filter((token) => ![
    'a', 'an', 'and', 'around', 'best', 'buy', 'find', 'for', 'get', 'good', 'great',
    'i', 'in', 'item', 'items', 'look', 'looking', 'me', 'my', 'need', 'of',
    'nice', 'on', 'please', 'product', 'products', 'search', 'searching', 'show', 'the',
    'to', 'want', 'with', 'near',
  ].includes(token))
  if (!tokens.length) {
    if (intent.minPrice !== undefined || intent.maxPrice !== undefined || intent.sort) return []
    return [{ terms: [normalized], categories: [] }]
  }

  const matchedConcepts = CONCEPTS.filter((concept) => concept.terms.some((term) => includesPhrase(normalized, term)))
  // Category fallback is helpful for one clear intent ("perfume" → beauty),
  // but must not make a multi-product query like "phone charger" match every
  // item in Electronics merely because both words share that category.
  const allowCategoryFallback = matchedConcepts.length === 1
  return tokens.map((token) => {
    const terms = new Set<string>([token])
    // Cheap plural/singular tolerance for ordinary English terms.
    if (token.length > 4 && token.endsWith('ies')) terms.add(token.slice(0, -3) + 'y')
    else if (token.length > 4 && token.endsWith('s')) terms.add(token.slice(0, -1))
    else if (token.length > 3) terms.add(token + 's')
    for (const synonym of GENDER_TERMS[token] ?? []) terms.add(synonym)

    const categories = new Set<string>()
    for (const concept of matchedConcepts) {
      const matchedTerms = concept.terms.filter((term) => includesPhrase(normalized, term))
      const matchedTokens = new Set(matchedTerms.flatMap((term) => normalizeSearchText(term).split(' ')))
      if (!matchedTokens.has(token)) continue
      concept.terms.forEach((term) => terms.add(normalizeSearchText(term)))
      if (allowCategoryFallback) concept.categories.forEach((category) => categories.add(category))
    }
    return { terms: [...terms], categories: [...categories] }
  })
}

export function searchTextMatchesGroup(group: SearchTermGroup, values: Array<string | null | undefined>, category?: string | null): boolean {
  if (group.categories.some((key) => key === category)) return true
  const normalizedValues = values.filter((value): value is string => Boolean(value)).map(normalizeSearchText)
  return group.terms.some((term) => {
    const normalizedTerm = normalizeSearchText(term)
    return normalizedTerm.length > 0 && normalizedValues.some((value) => value.includes(normalizedTerm))
  })
}

export function scoreListingSearch(input: {
  title: string
  description?: string | null
  category?: string | null
  area?: string | null
  county?: string | null
  brand?: string | null
  model?: string | null
  attributes?: unknown
}, query: string): number {
  const parsed = parseSearchIntent(query)
  const normalizedQuery = normalizeSearchText(parsed.text)
  const title = normalizeSearchText(input.title)
  const description = normalizeSearchText(input.description ?? '')
  const category = normalizeSearchText(input.category ?? '')
  const location = normalizeSearchText([input.area, input.county].filter(Boolean).join(' '))
  const brandModel = normalizeSearchText([input.brand, input.model].filter(Boolean).join(' '))
  const attributes = normalizeSearchText(getSearchableAttributeValues(input.attributes).join(' '))
  let score = !normalizedQuery ? 0 : title === normalizedQuery ? 1000 : title.startsWith(normalizedQuery) ? 600 : title.includes(normalizedQuery) ? 400 : 0
  for (const group of getSearchTermGroups(query)) {
    if (group.terms.some((term) => title.includes(normalizeSearchText(term)))) score += 40
    else if (group.terms.some((term) => brandModel.includes(normalizeSearchText(term)))) score += 55
    else if (group.terms.some((term) => attributes.includes(normalizeSearchText(term)))) score += 36
    else if (group.categories.some((key) => key === input.category) || group.terms.some((term) => category.includes(normalizeSearchText(term)))) score += 24
    else if (group.terms.some((term) => description.includes(normalizeSearchText(term)))) score += 18
    else if (group.terms.some((term) => location.includes(normalizeSearchText(term)))) score += 3
  }
  return score
}

/**
 * Add bounded shop variety to ranked search results.
 * At each position, prefer a shop not seen in the previous two results when
 * its next result is within three places. This preserves each shop's internal
 * relevance order and prevents a distant, weaker match from jumping the queue.
 * A linked index avoids repeated array splices on the bounded candidate set.
 */
export function diversifySearchResultsBySeller<T>(
  items: readonly T[],
  getSellerId: (item: T) => string,
): T[] {
  if (items.length < 2) return [...items]

  const next = Array.from({ length: items.length }, (_, index) =>
    index + 1 < items.length ? index + 1 : -1,
  )
  const diversified: T[] = []
  let head = 0
  const maxLookahead = 3
  const recentShopWindow = 2

  while (head !== -1) {
    const recentShops = new Set(
      diversified.slice(-recentShopWindow).map(getSellerId),
    )
    let previous = -1
    let cursor = head
    let selected = head
    let selectedPrevious = -1

    for (let offset = 0; cursor !== -1 && offset <= maxLookahead; offset += 1) {
      if (!recentShops.has(getSellerId(items[cursor]!))) {
        selected = cursor
        selectedPrevious = previous
        break
      }
      previous = cursor
      cursor = next[cursor]!
    }

    const afterSelected = next[selected]!
    if (selectedPrevious === -1) head = afterSelected
    else next[selectedPrevious] = afterSelected
    diversified.push(items[selected]!)
  }

  return diversified
}
