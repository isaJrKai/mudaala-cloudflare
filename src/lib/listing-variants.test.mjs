import { describe, expect, test } from 'bun:test'
import { listingUpdateSchema, listingVariantsSchema } from './validation.ts'

const validVariant = {
  label: 'Black · 128 GB',
  options: { Colour: 'Black', Storage: '128 GB' },
  sku: 'PHONE-BLK-128',
  price: 250000,
  stockQuantity: 0,
  trackInventory: true,
  availabilityStatus: 'UNKNOWN',
  photos: [],
}

describe('listing variants', () => {
  test('accepts a structured variant with an explicitly tracked zero balance', () => {
    expect(listingVariantsSchema.safeParse([validVariant]).success).toBe(true)
  })

  test('requires an explicit balance when inventory tracking is enabled', () => {
    const { stockQuantity: _stockQuantity, ...withoutStock } = validVariant
    expect(listingVariantsSchema.safeParse([withoutStock]).success).toBe(false)
  })

  test('rejects empty option combinations, names and values', () => {
    expect(listingVariantsSchema.safeParse([{ ...validVariant, options: {} }]).success).toBe(false)
    expect(listingVariantsSchema.safeParse([{ ...validVariant, options: { Colour: '' } }]).success).toBe(false)
    expect(listingVariantsSchema.safeParse([{ ...validVariant, options: { '': 'Black' } }]).success).toBe(false)
  })

  test('rejects option detail names that differ only by case', () => {
    expect(listingVariantsSchema.safeParse([{
      ...validVariant,
      options: { Colour: 'Black', colour: 'Blue' },
    }]).success).toBe(false)
  })

  test('rejects fractional UGX variant overrides', () => {
    expect(listingVariantsSchema.safeParse([{ ...validVariant, price: 250000.5 }]).success).toBe(false)
  })

  test('allows clearing variants in the same listing edit payload', () => {
    expect(listingUpdateSchema.safeParse({ variants: [] }).success).toBe(true)
    expect(listingUpdateSchema.safeParse({}).success).toBe(false)
  })

  test('rejects more than 100 variants', () => {
    expect(listingVariantsSchema.safeParse(Array.from({ length: 101 }, (_, index) => ({
      ...validVariant,
      label: 'Variant ' + index,
      options: { Colour: 'Colour ' + index },
    }))).success).toBe(false)
  })
})
