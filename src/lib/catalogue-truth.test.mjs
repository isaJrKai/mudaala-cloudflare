import { describe, expect, it } from 'bun:test'
import {
  assessListingAvailability,
  availabilityFreshnessWindowHours,
  availabilityStatusLabel,
} from './catalogue-truth.ts'

const now = new Date('2026-12-30T12:00:00.000Z')
const atAge = (hours) => new Date(now.getTime() - hours * 3_600_000)

describe('catalogue availability evidence', () => {
  it('does not treat unknown or missing timestamps as evidence', () => {
    expect(assessListingAvailability({
      status: 'UNKNOWN',
      updatedAt: atAge(1),
      category: 'electronics',
      now,
    }).kind).toBe('UNKNOWN')

    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: null,
      category: 'electronics',
      now,
    }).kind).toBe('UNKNOWN')
  })

  it('uses a short freshness window for food and produce', () => {
    expect(availabilityFreshnessWindowHours('food-groceries')).toBe(12)
    expect(availabilityFreshnessWindowHours('farm-produce')).toBe(12)
    expect(availabilityFreshnessWindowHours('prepared-food-drinks')).toBe(12)
    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: atAge(12),
      category: 'farm-produce',
      now,
    }).kind).toBe('FRESH')
    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: atAge(12.01),
      category: 'farm-produce',
      now,
    }).kind).toBe('STALE')
  })

  it('allows the longer durable-goods window without making it permanent', () => {
    expect(availabilityFreshnessWindowHours('electronics')).toBe(168)
    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: atAge(168),
      category: 'electronics',
      now,
    }).kind).toBe('FRESH')
    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: atAge(168.01),
      category: 'electronics',
      now,
    }).kind).toBe('STALE')
  })

  it('treats old out-of-stock reports as stale evidence, not eternal truth', () => {
    const result = assessListingAvailability({
      status: 'OUT_OF_STOCK',
      updatedAt: atAge(80),
      category: 'textiles-clothing',
      now,
    })
    expect(result.kind).toBe('STALE')
    expect(result.status).toBe('OUT_OF_STOCK')
  })

  it('rejects invalid and materially future-dated timestamps', () => {
    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: 'not-a-date',
      category: 'other',
      now,
    }).kind).toBe('UNKNOWN')

    expect(assessListingAvailability({
      status: 'IN_STOCK',
      updatedAt: new Date(now.getTime() + 6 * 60_000),
      category: 'other',
      now,
    }).kind).toBe('UNKNOWN')
  })

  it('clamps small clock skew and maps labels explicitly', () => {
    const result = assessListingAvailability({
      status: 'AVAILABLE_ON_ORDER',
      updatedAt: new Date(now.getTime() + 2 * 60_000),
      category: 'services',
      now,
    })
    expect(result.kind).toBe('FRESH')
    expect(result.ageHours).toBe(0)
    expect(availabilityStatusLabel('AVAILABLE_ON_ORDER')).toBe('Available on order')
    expect(availabilityStatusLabel('UNKNOWN')).toBe('Availability not confirmed')
  })

  it('uses the conservative general window for unrecognised categories', () => {
    expect(availabilityFreshnessWindowHours('unmapped-category')).toBe(72)
  })
})
