import { describe, expect, it } from 'bun:test'
import { businessProductUpdateSchema, saleRequestFingerprint } from './business-records'
import { UNITS, UNIT_KEYS, unitOptionsForCategory } from './constants'
import { formatPrice, formatQuantity } from './format'

describe('business product public listing relationship', () => {
  it('accepts an explicit listing ID and a deliberate unlink', () => {
    expect(businessProductUpdateSchema.safeParse({ listingId: 'listing_123' }).success).toBe(true)
    expect(businessProductUpdateSchema.safeParse({ listingId: null }).success).toBe(true)
  })
  it('does not accept blank or overlong listing IDs', () => {
    expect(businessProductUpdateSchema.safeParse({ listingId: '' }).success).toBe(false)
    expect(businessProductUpdateSchema.safeParse({ listingId: 'x'.repeat(65) }).success).toBe(false)
  })
})

describe('sale request fingerprints', () => {
  it('normalizes item ordering and default channel semantics', () => {
    const first = saleRequestFingerprint({
      items: [
        { productId: 'product_b', quantity: 2 },
        { productId: 'product_a', quantity: 1.5 },
      ],
    })
    const replay = saleRequestFingerprint({
      channel: 'OTHER',
      notes: null,
      enquiryId: null,
      items: [
        { productId: 'product_a', quantity: 1.5 },
        { productId: 'product_b', quantity: 2 },
      ],
    })
    expect(first).toBe(replay)
  })

  it('changes when a quantity or explicit price changes', () => {
    const base = {
      channel: 'OTHER',
      items: [{ productId: 'product_a', quantity: 1 }],
    }
    expect(saleRequestFingerprint(base)).not.toBe(saleRequestFingerprint({
      ...base, items: [{ productId: 'product_a', quantity: 2 }],
    }))
    expect(saleRequestFingerprint(base)).not.toBe(saleRequestFingerprint({
      ...base, items: [{ productId: 'product_a', quantity: 1, unitPrice: 1000 }],
    }))
  })
})

describe('product-specific selling and stock units', () => {
  it('offers pair first for shoes and keeps other measures available', () => {
    const options=unitOptionsForCategory('textiles-clothing','fashion-shoes')
    expect(options[0]).toEqual({key:'pair',label:'pair'})
    expect(options.map(option=>option.key)).toContain('piece')
    expect(options.map(option=>option.key)).toContain('set')
  })
  it('prioritises measures for groceries, hardware and livestock', () => {
    expect(unitOptionsForCategory('food-groceries')[0].key).toBe('kg')
    const hardware=unitOptionsForCategory('hardware-building','hardware-materials')
    expect(hardware[0].key).toBe('piece')
    expect(hardware.map(option=>option.key)).toContain('metre')
    expect(unitOptionsForCategory('farm-produce','farm-livestock')[0].key).toBe('head')
  })
  it('keeps standard units unique and all standard measures available', () => {
    expect(new Set(UNIT_KEYS).size).toBe(UNIT_KEYS.length)
    expect(unitOptionsForCategory('other').map(option=>option.key)).toEqual(UNITS.map(option=>option.key))
  })
  it('formats per-unit prices and quantities consistently', () => {
    expect(formatPrice(45000,'pair')).toBe('USh 45,000 / pair')
    expect(formatPrice(25000,'square-metre')).toBe('USh 25,000 / square metre')
    expect(formatQuantity(1,'pair')).toBe('1 pair')
    expect(formatQuantity(4,'pair')).toBe('4 pairs')
    expect(formatQuantity(3,'square-metre')).toBe('3 square metres')
    expect(formatQuantity(2,'kg')).toBe('2 kg')
  })
})
