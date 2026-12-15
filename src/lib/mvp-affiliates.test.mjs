import { describe, expect, test } from 'bun:test'
import { mvpOfferCreateSchema } from './mvp-affiliates.ts'

const offer = (commissionType, commissionValue) => ({
  listingId: 'listing_123',
  commissionType,
  commissionValue,
  applicationMode: 'APPROVAL',
  attributionWindowDays: 14,
  termsText: 'A reward qualifies only after the buyer confirms receipt and the merchant pays the partner.',
})

describe('MVP reward money inputs', () => {
  test('accepts percentage rewards with up to two decimal places', () => {
    expect(mvpOfferCreateSchema.safeParse(offer('PERCENT', 8.25)).success).toBe(true)
  })

  test('rejects percentage rewards above the 50 percent ceiling', () => {
    expect(mvpOfferCreateSchema.safeParse(offer('PERCENT', 50.01)).success).toBe(false)
  })

  test('accepts whole UGX fixed-per-item rewards', () => {
    expect(mvpOfferCreateSchema.safeParse(offer('FIXED_PER_UNIT', 2500)).success).toBe(true)
  })

  test('rejects fractional UGX fixed-per-item rewards', () => {
    expect(mvpOfferCreateSchema.safeParse(offer('FIXED_PER_UNIT', 2500.5)).success).toBe(false)
  })
})
