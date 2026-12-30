import { describe, expect, it } from 'bun:test'
import { CATEGORY_KEYS } from './constants.ts'
import { CATALOGUE_SEARCH_CONCEPTS } from './local-catalogue-terms.ts'

describe('local catalogue search terms', () => {
  it('has stable unique concept IDs and non-empty canonical terms', () => {
    const ids = CATALOGUE_SEARCH_CONCEPTS.map((concept) => concept.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(CATALOGUE_SEARCH_CONCEPTS.length).toBeGreaterThan(0)

    for (const concept of CATALOGUE_SEARCH_CONCEPTS) {
      expect(concept.terms.length).toBeGreaterThan(0)
      expect(concept.terms.every((term) => typeof term === 'string' && term.trim().length > 0)).toBe(true)
      expect(concept.categories.length).toBeGreaterThan(0)
      expect(concept.categories.every((category) => CATEGORY_KEYS.includes(category))).toBe(true)
      expect(concept.provenance).toBe('legacy-search-concepts')
      expect(concept.reviewStatus).toBe('LEGACY_UNREVIEWED')
      expect(concept.languageTags).toEqual(['und'])
    }
  })

  it('preserves the existing Uganda-market terms without claiming native review', () => {
    const allTerms = new Set(CATALOGUE_SEARCH_CONCEPTS.flatMap((concept) => concept.terms))
    for (const term of ['essimu', 'engatto', 'amatooke', 'dodo', 'nakati', 'sukuma wiki', 'simsim']) {
      expect(allTerms.has(term)).toBe(true)
    }

    const phone = CATALOGUE_SEARCH_CONCEPTS.find((concept) => concept.id === 'phones')
    expect(phone?.categories).toContain('electronics')
    expect(phone?.reviewStatus).toBe('LEGACY_UNREVIEWED')
  })
})
