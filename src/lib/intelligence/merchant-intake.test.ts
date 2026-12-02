import { describe, expect, test } from 'bun:test'
import type { MerchantIntakeFact } from './contracts'
import {
  createMerchantIntakeDraft,
  markMerchantIntakeReadyForOwnerReview,
  mergeMerchantIntakeFacts,
  merchantIntakeFieldValues,
} from './merchant-intake'

const fact = (id: string, field: string, value: string, source: MerchantIntakeFact['source'] = 'telegram_text'): MerchantIntakeFact => ({
  id, field, value, source, extraction: 'deterministic', confidence: 1, observedAt: '2026-12-02T12:00:00.000Z',
})

describe('merchant intake evidence contracts', () => {
  test('creates a draft bound to the server-resolved owner and channel', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram', now: new Date('2026-12-02T12:00:00.000Z') })
    expect(draft.ownerId).toBe('merchant-1')
    expect(draft.channel).toBe('telegram')
    expect(draft.status).toBe('collecting')
    expect(draft.facts).toEqual([])
  })

  test('merges facts from mixed sources without depending on message order', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram' })
    const merged = mergeMerchantIntakeFacts(draft, [
      fact('f1', 'shop.area', 'Kikuubo', 'telegram_text'),
      fact('f2', 'shop.county', 'Kampala', 'telegram_location'),
      fact('f3', 'products.p1.title', 'iPhone 13', 'telegram_caption'),
    ])
    expect(merchantIntakeFieldValues(merged, 'shop.area')).toEqual(['Kikuubo'])
    expect(merchantIntakeFieldValues(merged, 'shop.county')).toEqual(['Kampala'])
    expect(merged.status).toBe('collecting')
  })

  test('preserves conflicting prices and requires review instead of choosing one', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram' })
    const merged = mergeMerchantIntakeFacts(draft, [
      fact('price-1', 'products.p1.price', '1200000'),
      fact('price-2', 'products.p1.price', '1250000', 'telegram_caption'),
    ])
    expect(merged.status).toBe('needs_review')
    expect(merged.conflicts).toEqual([{ field: 'products.p1.price', factIds: ['price-1', 'price-2'] }])
    expect(merchantIntakeFieldValues(merged, 'products.p1.price')).toEqual(['1200000', '1250000'])
    expect(() => markMerchantIntakeReadyForOwnerReview(merged)).toThrow()
  })

  test('deduplicates repeated evidence IDs and never silently overwrites facts', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram' })
    const first = fact('same-id', 'shop.name', 'Kaiso Electronics')
    const merged = mergeMerchantIntakeFacts(draft, [first, first])
    expect(merged.facts).toHaveLength(1)
    expect(mergeMerchantIntakeFacts(merged, [first]).facts).toHaveLength(1)
  })

  test('rejects malformed, oversized and non-finite facts', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram' })
    expect(() => mergeMerchantIntakeFacts(draft, [fact('bad', 'shop.name;drop', 'bad')])).toThrow()
    expect(() => mergeMerchantIntakeFacts(draft, [{ ...fact('bad-number', 'shop.price', '1'), value: Number.NaN }])).toThrow()
    expect(() => mergeMerchantIntakeFacts(draft, [{ ...fact('bad-confidence', 'shop.name', 'x'), confidence: 1.1 }])).toThrow()
  })

  test('only advances to owner review after conflicts are resolved', () => {
    const draft = createMerchantIntakeDraft({ ownerId: 'merchant-1', channel: 'telegram' })
    const merged = mergeMerchantIntakeFacts(draft, [fact('f1', 'shop.name', 'Kaiso')])
    expect(markMerchantIntakeReadyForOwnerReview(merged).status).toBe('ready_for_owner_review')
  })
})
