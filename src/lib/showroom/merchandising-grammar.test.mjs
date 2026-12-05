import { describe, expect, test } from 'bun:test'
import {
  MERCHANDISING_GRAMMARS,
  calculateUnitPrice,
  composeShowroomTokens,
  formatUgx,
  grammarForCategory,
  proposeMerchandisingGrammar,
  resolveMerchandisingGrammar,
  validateTypedAttributes,
} from './merchandising-grammar.ts'

describe('Mudaala merchandising grammars', () => {
  test('defines four materially distinct reference grammars', () => {
    expect(Object.keys(MERCHANDISING_GRAMMARS)).toEqual(['editorial', 'aisle', 'specification', 'room'])
    expect(MERCHANDISING_GRAMMARS.editorial.mediaRatio).toBe('4:5')
    expect(MERCHANDISING_GRAMMARS.aisle.gridColumns.mobile).toBe(3)
    expect(MERCHANDISING_GRAMMARS.specification.cardDensity).toBe('data-led-row')
    expect(MERCHANDISING_GRAMMARS.room.mediaRatio).toBe('3:2')
    expect(new Set(Object.values(MERCHANDISING_GRAMMARS).map((item) => item.primaryAction)).size).toBe(4)
  })

  test('resolves common Kampala retail categories', () => {
    expect(grammarForCategory('Fashion & Clothing')).toBe('editorial')
    expect(grammarForCategory('Supermarket / Grocery')).toBe('aisle')
    expect(grammarForCategory('Building Materials and Hardware')).toBe('specification')
    expect(grammarForCategory('Living Room Furniture')).toBe('room')
  })

  test('merchant-confirmed category binding wins over inferred category', () => {
    const result = resolveMerchandisingGrammar({
      category: 'Furniture',
      categoryBindings: [{ categoryKey: 'Furniture', grammarId: 'room', source: 'merchant-confirmed' }],
    })
    expect(result.id).toBe('room')
  })

  test('does not silently mutate the grammar of a live category', () => {
    const before = resolveMerchandisingGrammar({ category: 'Furniture', categoryBindings: [{ categoryKey: 'Furniture', grammarId: 'room', source: 'merchant-confirmed' }] })
    const proposal = proposeMerchandisingGrammar({ skuCount: 80, roomSceneDominant: false, hasSizeVariant: true, humanInPrimaryImages: true })
    const after = resolveMerchandisingGrammar({ category: 'Furniture', categoryBindings: [{ categoryKey: 'Furniture', grammarId: 'room', source: 'merchant-confirmed' }] })
    expect(proposal.grammarId).toBe('editorial')
    expect(after.id).toBe(before.id)
  })

  test('does not guess a grammar when catalogue evidence is absent', () => {
    const proposal = proposeMerchandisingGrammar({ skuCount: 0 })
    expect(proposal.grammarId).toBeNull()
    expect(proposal.confidence).toBe(0)
    expect(proposal.requiresMerchantConfirmation).toBe(true)
  })

  test('uses pack-size and Kampala price signals to propose an Aisle', () => {
    const proposal = proposeMerchandisingGrammar({ skuCount: 80, medianUnitPrice: 8500, hasPackSize: true })
    expect(proposal.grammarId).toBe('aisle')
    expect(proposal.confidence).toBeGreaterThan(0)
  })

  test('uses high typical ticket value and dimensions to support Room', () => {
    const proposal = proposeMerchandisingGrammar({ skuCount: 24, medianUnitPrice: 900000, hasDimensions: true })
    expect(proposal.grammarId).toBe('room')
  })

  test('blocks an invalid Editorial proposal for a large technical catalogue', () => {
    const proposal = proposeMerchandisingGrammar({ skuCount: 1500, numericAttributesPerProduct: 8, hasSizeVariant: true })
    expect(proposal.blocked).toBe(true)
    expect(proposal.grammarId).toBe('specification')
    expect(proposal.requiresMerchantConfirmation).toBe(true)
  })

  test('validates typed attributes and measurement units', () => {
    expect(validateTypedAttributes([
      { key: 'width', label: 'Width', kind: 'measurement', value: 2.1, unit: 'm', displayOrder: 0 },
      { key: 'material', label: 'Material', kind: 'text', value: 'Mahogany', displayOrder: 1 },
    ]).valid).toBe(true)
    expect(validateTypedAttributes([
      { key: 'width', label: 'Width', kind: 'measurement', value: '2.1', displayOrder: 0 },
    ]).valid).toBe(false)
  })

  test('formats integer UGX and computes approximate unit prices in UGX 50 steps', () => {
    expect(formatUgx(32000)).toBe('UGX 32,000')
    expect(calculateUnitPrice(8500, 2.5)).toBe(3400)
    expect(calculateUnitPrice(1000, 3)).toBe(350)
  })

  test('identity tokens cannot override grammar presentation tokens', () => {
    const result = composeShowroomTokens(MERCHANDISING_GRAMMARS.aisle, {
      primaryColor: '#0B2E24', accentColor: '#E9B824', fontFamily: 'Inter',
      ...{ mediaRatio: '4:5', columns: [2, 2, 2], cardDensity: 'image-led' },
    })
    expect(result.grammar.mediaRatio).toBe('1:1')
    expect(result.grammar.columns).toEqual([3, 4, 6])
    expect(result.identity.primaryColor).toBe('#0B2E24')
  })
})
