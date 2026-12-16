import { describe, expect, test } from 'bun:test'
import { CATEGORIES } from './constants.ts'
import { PRODUCT_TAXONOMY, displayTaxonomyAttributes, findTaxonomyNode, isValidTaxonomyAttributes, taxonomyAncestors, taxonomyChildren } from './product-taxonomy.ts'

describe('product taxonomy', () => {
  test('provides a root node for every supported listing category', () => {
    const roots = new Set(PRODUCT_TAXONOMY.filter((node) => node.parentId === null).map((node) => node.id))
    expect(CATEGORIES.every((category) => roots.has(category.key))).toBe(true)
  })

  test('uses unique stable IDs and valid parent relationships', () => {
    const ids = PRODUCT_TAXONOMY.map((node) => node.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(PRODUCT_TAXONOMY.every((node) => node.parentId === null || findTaxonomyNode(node.parentId) !== undefined)).toBe(true)
  })

  test('provides useful optional leaves for local merchant categories', () => {
    for (const id of [
      'prepared-ready-meals', 'prepared-baked-snacks', 'prepared-beverages',
      'household-cleaning-laundry', 'household-paper-hygiene',
      'home-decor-furniture', 'transport-delivery', 'livestock-animal-feed',
      'arts-handmade', 'arts-pottery', 'scrap-metals', 'scrap-plastics', 'scrap-paper',
    ]) {
      expect(findTaxonomyNode(id)).toBeDefined()
      expect(taxonomyAncestors(id).length).toBeGreaterThan(1)
    }
  })

  test('preserves custom text values while keeping enum values constrained', () => {
    expect(isValidTaxonomyAttributes('electronics-smartphones', {
      brand: 'A local phone brand', model: 'Custom model', network: 'Local carrier',
    })).toBe(true)
    expect(isValidTaxonomyAttributes('electronics-smartphones', { condition: 'NOT_A_REAL_CONDITION' })).toBe(false)
  })

  test('keeps generic other products available without forcing irrelevant attributes', () => {
    expect(taxonomyChildren('other').map((node) => node.id)).toContain('other-products')
    expect(isValidTaxonomyAttributes('other-products', { sellerSpecificField: 'value' })).toBe(false)
    expect(isValidTaxonomyAttributes('other-products', {})).toBe(true)
  })

  test('formats only populated, taxonomy-defined product attributes in their declared order', () => {
    expect(displayTaxonomyAttributes('electronics-smartphones', {
      brand: 'Tecno',
      model: 'Camon 30',
      storage: '128GB',
      condition: 'LIKE_NEW',
      network: '4G',
      unexpected: 'must not render',
    })).toEqual([
      { key: 'brand', label: 'Brand', value: 'Tecno' },
      { key: 'model', label: 'Model', value: 'Camon 30' },
      { key: 'storage', label: 'Storage', value: '128GB' },
      { key: 'condition', label: 'Condition', value: 'Like New' },
      { key: 'network', label: 'Network', value: '4G' },
    ])
  })

  test('preserves explicit false boolean values and omits malformed or empty values', () => {
    expect(displayTaxonomyAttributes('arts-handmade', {
      handmade: false,
      material: '  ',
      dimensions: 42,
      unexpected: 'ignore',
    })).toEqual([
      { key: 'material', label: 'Material', value: '  ' },
    ].filter((attribute) => attribute.value.trim().length > 0))
    expect(displayTaxonomyAttributes('arts-handmade', { handmade: false })).toEqual([
      { key: 'handmade', label: 'Handmade', value: 'No' },
    ])
  })
})
