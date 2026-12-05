/**
 * Mudaala merchandising grammar registry.
 *
 * The grammar owns commercial composition. Merchant identity tokens are
 * deliberately separate and cannot override the layout, density or hierarchy.
 * Category bindings are explicit inputs; this module never mutates a live shop.
 */

export type MerchandisingGrammarId = 'editorial' | 'aisle' | 'specification' | 'room'
export type GrammarVertical = 'fashion' | 'grocery' | 'hardware' | 'furniture'
export type CardDensity = 'image-led' | 'balanced-compact' | 'data-led-row' | 'spacious-scene'
export type PriceModel = 'simple' | 'unit-price' | 'quantity-tiers' | 'total-instalments-delivery'
export type PrimaryAction = 'select-variant' | 'quick-add' | 'bulk-add-or-quote' | 'enquire-or-book-viewing'
export type NavigationModel = 'collections-and-edits' | 'aisles-and-search' | 'specification-search-and-tree' | 'shop-by-room-and-style'
export type MediaTreatment = 'model-on-location' | 'packshot' | 'technical-with-scale' | 'styled-room-scene'
export type DetailLayout = 'gallery-first' | 'data-first-compact' | 'data-first-table' | 'scene-first'
export type ListingCopyLength = 'short' | 'medium' | 'long'

export type MerchandisingGrammar = {
  id: MerchandisingGrammarId
  version: 1
  vertical: GrammarVertical
  mediaRatio: '4:5' | '1:1' | '3:2'
  mediaTreatment: MediaTreatment
  gridColumns: { mobile: number; tablet: number; desktop: number }
  cardDensity: CardDensity
  rhythm: { sectionMinPx: number; sectionMaxPx: number; cardGapPx: number }
  attributeOrder: readonly string[]
  priceModel: PriceModel
  primaryAction: PrimaryAction
  secondaryAction: string
  navigationModel: NavigationModel
  discoveryBias: 'browse-led' | 'search-led'
  detailLayout: DetailLayout
  trustSignals: readonly string[]
  listingCopyLength: ListingCopyLength
}

export const MERCHANDISING_GRAMMARS: Readonly<Record<MerchandisingGrammarId, MerchandisingGrammar>> = {
  editorial: {
    id: 'editorial', version: 1, vertical: 'fashion', mediaRatio: '4:5',
    mediaTreatment: 'model-on-location', gridColumns: { mobile: 2, tablet: 3, desktop: 4 },
    cardDensity: 'image-led', rhythm: { sectionMinPx: 48, sectionMaxPx: 96, cardGapPx: 28 },
    attributeOrder: ['size', 'colour', 'fabric', 'fit'], priceModel: 'simple',
    primaryAction: 'select-variant', secondaryAction: 'save-to-wishlist',
    navigationModel: 'collections-and-edits', discoveryBias: 'browse-led',
    detailLayout: 'gallery-first', trustSignals: ['returns-window', 'seller-contact', 'delivery-summary'],
    listingCopyLength: 'medium',
  },
  aisle: {
    id: 'aisle', version: 1, vertical: 'grocery', mediaRatio: '1:1',
    mediaTreatment: 'packshot', gridColumns: { mobile: 3, tablet: 4, desktop: 6 },
    cardDensity: 'balanced-compact', rhythm: { sectionMinPx: 16, sectionMaxPx: 24, cardGapPx: 8 },
    attributeOrder: ['pack-size', 'unit-price', 'offer', 'stock'], priceModel: 'unit-price',
    primaryAction: 'quick-add', secondaryAction: 'buy-again',
    navigationModel: 'aisles-and-search', discoveryBias: 'search-led',
    detailLayout: 'data-first-compact', trustSignals: ['live-stock', 'delivery-window', 'basket-subtotal'],
    listingCopyLength: 'short',
  },
  specification: {
    id: 'specification', version: 1, vertical: 'hardware', mediaRatio: '1:1',
    mediaTreatment: 'technical-with-scale', gridColumns: { mobile: 1, tablet: 2, desktop: 2 },
    cardDensity: 'data-led-row', rhythm: { sectionMinPx: 8, sectionMaxPx: 16, cardGapPx: 8 },
    attributeOrder: ['dimensions', 'material', 'gauge', 'stock-quantity', 'sku'], priceModel: 'quantity-tiers',
    primaryAction: 'bulk-add-or-quote', secondaryAction: 'download-spec-or-request-sample',
    navigationModel: 'specification-search-and-tree', discoveryBias: 'search-led',
    detailLayout: 'data-first-table', trustSignals: ['numeric-stock-depth', 'quantity-price-tiers', 'pickup-and-freight-options'],
    listingCopyLength: 'long',
  },
  room: {
    id: 'room', version: 1, vertical: 'furniture', mediaRatio: '3:2',
    mediaTreatment: 'styled-room-scene', gridColumns: { mobile: 1, tablet: 2, desktop: 3 },
    cardDensity: 'spacious-scene', rhythm: { sectionMinPx: 80, sectionMaxPx: 140, cardGapPx: 40 },
    attributeOrder: ['dimensions', 'material', 'delivery-charge', 'lead-time', 'assembly', 'warranty', 'instalment'], priceModel: 'total-instalments-delivery',
    primaryAction: 'enquire-or-book-viewing', secondaryAction: 'save-or-compare-dimensions',
    navigationModel: 'shop-by-room-and-style', discoveryBias: 'browse-led',
    detailLayout: 'scene-first', trustSignals: ['delivery-charge', 'lead-time', 'assembly-terms', 'warranty'],
    listingCopyLength: 'medium',
  },
} as const

export type CategoryGrammarBinding = {
  categoryKey: string
  grammarId: MerchandisingGrammarId
  source: 'merchant-confirmed' | 'platform-default'
  updatedAt?: string
}

export type GrammarResolutionInput = {
  category?: string | null
  templateVertical?: string | null
  categoryBindings?: readonly CategoryGrammarBinding[]
  storeFallback?: MerchandisingGrammarId
}

const CATEGORY_ALIASES: ReadonlyArray<{ grammar: MerchandisingGrammarId; terms: readonly string[] }> = [
  { grammar: 'editorial', terms: ['fashion', 'clothing', 'apparel', 'boutique', 'dress', 'shirt', 'trouser', 'footwear', 'shoe', 'sneaker', 'jewellery', 'jewelry', 'accessory', 'bag'] },
  { grammar: 'aisle', terms: ['grocery', 'supermarket', 'food', 'pantry', 'beverage', 'drink', 'produce', 'household consumable', 'personal care'] },
  { grammar: 'specification', terms: ['hardware', 'building material', 'construction', 'electrical', 'plumbing', 'tool', 'fastener', 'industrial', 'electronics', 'computer', 'phone'] },
  { grammar: 'room', terms: ['furniture', 'sofa', 'mattress', 'bedroom', 'living room', 'dining', 'interior', 'home decor', 'homeware'] },
]

function categoryKey(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export function grammarForCategory(category: string | null | undefined): MerchandisingGrammarId | null {
  const normalized = categoryKey(category || '')
  if (!normalized) return null
  for (const group of CATEGORY_ALIASES) {
    if (group.terms.some((term) => normalized === categoryKey(term) || normalized.includes(categoryKey(term)))) return group.grammar
  }
  return null
}

/** Resolve a category grammar without silently changing a merchant-confirmed binding. */
export function resolveMerchandisingGrammar(input: GrammarResolutionInput): MerchandisingGrammar {
  const key = categoryKey(input.category || '')
  const binding = input.categoryBindings?.find((item) => categoryKey(item.categoryKey) === key)
  if (binding) return MERCHANDISING_GRAMMARS[binding.grammarId]
  const inferred = grammarForCategory(input.category) || grammarForTemplateVertical(input.templateVertical)
  return MERCHANDISING_GRAMMARS[inferred || input.storeFallback || 'editorial']
}

export function grammarForTemplateVertical(vertical: string | null | undefined): MerchandisingGrammarId | null {
  const normalized = categoryKey(vertical || '')
  if (['fashion', 'footwear', 'jewellery', 'beauty'].includes(normalized)) return 'editorial'
  if (['food', 'grocery'].includes(normalized)) return 'aisle'
  if (['electronics', 'hardware'].includes(normalized)) return 'specification'
  if (['furniture', 'home'].includes(normalized)) return 'room'
  return null
}

export type CatalogueSignals = {
  skuCount: number
  medianUnitPrice?: number | null
  priceSpread?: number | null
  numericAttributesPerProduct?: number | null
  medianOrderQuantity?: number | null
  repeatPurchaseRate?: number | null
  enquiryToOrderRatio?: number | null
  hasPackSize?: boolean
  hasDimensions?: boolean
  hasSizeVariant?: boolean
  humanInPrimaryImages?: boolean
  packshotDominant?: boolean
  roomSceneDominant?: boolean
}

export type GrammarProposal = {
  grammarId: MerchandisingGrammarId | null
  confidence: number
  scores: Record<MerchandisingGrammarId, number>
  blocked: boolean
  reasons: string[]
  requiresMerchantConfirmation: true
}

/**
 * Deterministic first-pass proposal. It is intentionally advisory: callers must
 * persist a merchant-confirmed category binding before changing a live surface.
 */
export function proposeMerchandisingGrammar(signals: CatalogueSignals): GrammarProposal {
  const scores: Record<MerchandisingGrammarId, number> = { editorial: 0, aisle: 0, specification: 0, room: 0 }
  const reasons: string[] = []
  if (signals.hasSizeVariant) { scores.editorial += 4; reasons.push('Size variants point toward fashion merchandising.') }
  if (signals.humanInPrimaryImages) { scores.editorial += 3; reasons.push('People-led primary photography supports Editorial.') }
  if (signals.hasPackSize) { scores.aisle += 5; reasons.push('Pack-size data supports unit-price shopping.') }
  if ((signals.medianUnitPrice ?? Number.POSITIVE_INFINITY) <= 25_000) { scores.aisle += 2; reasons.push('Lower typical basket prices support fast restocking.') }
  if ((signals.medianUnitPrice ?? 0) >= 500_000) { scores.room += 2; reasons.push('Higher typical ticket values support considered product evaluation.') }
  if ((signals.repeatPurchaseRate ?? 0) >= 0.25) { scores.aisle += 2; reasons.push('Repeat purchasing supports a restocking workflow.') }
  if ((signals.medianOrderQuantity ?? 0) >= 10) { scores.specification += 3; reasons.push('Higher median order quantity supports bulk buying.') }
  if ((signals.numericAttributesPerProduct ?? 0) >= 4) { scores.specification += 3; reasons.push('Dense numeric attributes support specification-led discovery.') }
  if (signals.hasDimensions) { scores.specification += 1; scores.room += 2; reasons.push('Typed dimensions are important to this catalogue.') }
  if (signals.roomSceneDominant) { scores.room += 5; reasons.push('Room-scene photography supports spatial evaluation.') }
  if ((signals.enquiryToOrderRatio ?? 0) >= 0.4) { scores.room += 1; scores.specification += 1; reasons.push('Enquiry-led conversion supports assisted buying.') }
  if (signals.packshotDominant) { scores.aisle += 2; reasons.push('Packshot-dominant imagery supports compact aisle browsing.') }

  const ordered = (Object.keys(scores) as MerchandisingGrammarId[]).sort((a, b) => scores[b] - scores[a])
  const grammarId = ordered[0]
  const total = Object.values(scores).reduce((sum, value) => sum + value, 0)
  if (total === 0) {
    return {
      grammarId: null, confidence: 0, scores, blocked: false,
      reasons: ['Not enough catalogue evidence to propose a grammar.'],
      requiresMerchantConfirmation: true,
    }
  }
  const confidence = Math.round((scores[grammarId] / total) * 100)
  const blocked = signals.skuCount > 1000 && (signals.numericAttributesPerProduct ?? 0) > 6 && grammarId === 'editorial'
  if (blocked) reasons.push('Editorial is blocked for catalogues above 1,000 SKUs with more than six numeric attributes per product.')
  return { grammarId: blocked ? 'specification' : grammarId, confidence, scores, blocked, reasons, requiresMerchantConfirmation: true }
}

export type TypedAttributeValue = {
  key: string
  label: string
  kind: 'text' | 'number' | 'boolean' | 'measurement'
  value: string | number | boolean
  unit?: string
  displayOrder: number
}

export function validateTypedAttributes(values: readonly TypedAttributeValue[]): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  const keys = new Set<string>()
  for (const attribute of values) {
    const key = categoryKey(attribute.key)
    if (!key) errors.push('Attribute key is required.')
    if (keys.has(key)) errors.push(`Duplicate attribute key: ${attribute.key}.`)
    keys.add(key)
    if (!attribute.label.trim()) errors.push(`Attribute ${attribute.key} needs a label.`)
    if (attribute.kind === 'number' || attribute.kind === 'measurement') {
      if (typeof attribute.value !== 'number' || !Number.isFinite(attribute.value)) errors.push(`Attribute ${attribute.key} must have a finite numeric value.`)
    }
    if (attribute.kind === 'measurement' && !attribute.unit?.trim()) errors.push(`Measurement ${attribute.key} needs a unit.`)
    if (!Number.isInteger(attribute.displayOrder) || attribute.displayOrder < 0) errors.push(`Attribute ${attribute.key} needs a non-negative integer display order.`)
  }
  return { valid: errors.length === 0, errors }
}

export function formatUgx(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('UGX amounts must be non-negative integer values.')
  return `UGX ${new Intl.NumberFormat('en-UG').format(value)}`
}

export function calculateUnitPrice(packPriceUgx: number, baseQuantity: number): number {
  if (!Number.isSafeInteger(packPriceUgx) || packPriceUgx < 0 || !Number.isFinite(baseQuantity) || baseQuantity <= 0) {
    throw new RangeError('A valid integer UGX pack price and positive base quantity are required.')
  }
  return Math.round((packPriceUgx / baseQuantity) / 50) * 50
}

/** Identity tokens are intentionally whitelisted; they cannot set layout tokens. */
export type MerchantIdentityTokens = { primaryColor?: string; accentColor?: string; fontFamily?: string; logoUrl?: string }
export type GrammarPresentationTokens = { mediaRatio: string; columns: number[]; cardDensity: CardDensity; sectionRhythm: number[] }
export function composeShowroomTokens(grammar: MerchandisingGrammar, identity: MerchantIdentityTokens): {
  grammar: GrammarPresentationTokens
  identity: MerchantIdentityTokens
} {
  return {
    grammar: {
      mediaRatio: grammar.mediaRatio,
      columns: [grammar.gridColumns.mobile, grammar.gridColumns.tablet, grammar.gridColumns.desktop],
      cardDensity: grammar.cardDensity,
      sectionRhythm: [grammar.rhythm.sectionMinPx, grammar.rhythm.sectionMaxPx, grammar.rhythm.cardGapPx],
    },
    identity: { primaryColor: identity.primaryColor, accentColor: identity.accentColor, fontFamily: identity.fontFamily, logoUrl: identity.logoUrl },
  }
}
