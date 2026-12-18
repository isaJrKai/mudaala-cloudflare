import { describe, expect, test } from 'bun:test'
import { listingCreateSchema } from './validation'
import { findProhibitedItem } from './constants'

const cakeEmoji = String.fromCodePoint(127874)
const validListing = {
  type: 'OFFER',
  title: 'Fresh cake for sale',
  description: 'Freshly baked cake made today for your family.',
  category: 'food-groceries',
  price: 1000,
  compareAtPrice: null,
  currency: 'UGX',
  unit: 'piece',
  quantity: 10,
  county: 'Kampala',
  country: 'UG',
  area: null,
  contactPhone: '0772345678',
  contactWhatsapp: null,
  photos: [],
}

describe('Mudaala listing content policy', () => {
  test('rejects emoji in listing titles', () => {
    const result = listingCreateSchema.safeParse({ ...validListing, title: 'Fresh cake ' + cakeEmoji + ' for sale' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('title') && issue.message.includes('Remove emojis'))).toBe(true)
    }
  })

  test('rejects emoji in listing descriptions', () => {
    const result = listingCreateSchema.safeParse({ ...validListing, description: 'Freshly baked cake made today ' + cakeEmoji + ' for your family.' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('description') && issue.message.includes('remove emojis'))).toBe(true)
    }
  })

  test('accepts plain descriptive listing copy', () => {
    expect(listingCreateSchema.safeParse(validListing).success).toBe(true)
  })
})


describe('regulated health product and therapeutic-claim safeguards', () => {
  test('holds medicine and medical-device listings for evidence review', () => {
    expect(findProhibitedItem(
      'Antidiabetic and antacid drugs',
      'DiaVance is a herbal antidiabetic product designed to manage diabetes mellitus type 2.',
    )?.id).toBe('regulated-health-products')

    expect(findProhibitedItem(
      'Home glucose testing device',
      'A medical device for home monitoring.',
    )?.id).toBe('regulated-health-products')
  })

  test('blocks disease-treatment claims even when the listing avoids medicine terminology', () => {
    expect(findProhibitedItem(
      'DiaVance Herbal Wellness Formula',
      'Designed to support healthy blood sugar levels and manage type 2 diabetes.',
    )?.id).toBe('unapproved-therapeutic-claims')

    expect(findProhibitedItem(
      'Herbal blend',
      'May support relief from hypertension and helps control high blood pressure.',
    )?.id).toBe('unapproved-therapeutic-claims')
  })

  test('blocks profile and product descriptions that promise products for diseases', () => {
    expect(findProhibitedItem(
      ' ',
      'We deal with herbal products designed for specific conditions or diseases depending on what you intend to buy.',
    )?.id).toBe('unapproved-therapeutic-claims')
  })

  test('keeps ordinary wellness, beauty and personal-care goods available', () => {
    expect(findProhibitedItem(
      'Ginger and cinnamon body oil',
      'A botanical skin moisturiser for everyday use.',
    )).toBeNull()

    expect(findProhibitedItem(
      'Herbal tea blend',
      'A warming drink made with ginger, cinnamon and lemon.',
    )).toBeNull()
  })
})
