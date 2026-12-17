// Bun executes this test file in CI; Bun's ambient test types are not part of the Next.js TypeScript build.
// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { rankDiscoveryCandidates, scoreDiscoveryOutcomeEvidence, scoreServiceFit } from './discovery-ranking'
import { buildBuyerAffinityProfile, createBuyerAffinitySnapshot, scoreBuyerAffinity } from './buyer-affinity'
import { buildShopNicheProfiles, scoreShopNicheAffinity } from './shop-niche'
import { isBuyerPersonalisationEnabled, isPulseRankingEnabled } from './env-flags'
import { findTaxonomyNode, isValidTaxonomyAttributes, isValidTaxonomyPath, taxonomyAncestors, taxonomyChildren } from './product-taxonomy'

const now = new Date('2026-11-17T12:00:00.000Z')
const candidate = (overrides: Record<string, unknown> = {}) => ({
  id: 'listing-1',
  userId: 'seller-1',
  category: 'electronics',
  type: 'OFFER',
  taxonomyId: 'electronics-smartphones',
  title: 'Samsung Galaxy smartphone',
  description: '128GB Android smartphone in good condition',
  county: 'Kampala',
  area: 'Ntinda',
  publishedAt: new Date('2026-11-16T12:00:00.000Z'),
  viewCount: 12,
  callClicks7d: 2,
  whatsappClicks7d: 4,
  shareClicks7d: 1,
  exposureCount7d: 3,
  ...overrides,
})

describe('product taxonomy', () => {
  it('preserves broad legacy category IDs and provides nested types', () => {
    expect(findTaxonomyNode('electronics')?.parentId).toBeNull()
    expect(findTaxonomyNode('electronics-smartphones')?.parentId).toBe('electronics-phones')
    expect(taxonomyAncestors('electronics-smartphones').map((node) => node.id)).toEqual([
      'electronics', 'electronics-phones', 'electronics-smartphones',
    ])
  })

  it('supports parent-child validation and category-specific attributes', () => {
    expect(isValidTaxonomyPath('electronics-phones', 'electronics-smartphones')).toBe(true)
    expect(isValidTaxonomyPath('electronics', 'electronics-smartphones')).toBe(false)
    expect(findTaxonomyNode('electronics-smartphones')?.attributes?.map((item) => item.key)).toContain('storage')
    expect(taxonomyChildren('textiles-clothing').map((node) => node.id)).toContain('fashion-clothing')
    expect(taxonomyChildren('fashion-clothing').map((node) => node.id)).toEqual(expect.arrayContaining(['fashion-hoodies', 'fashion-dresses', 'fashion-shirts']))
    expect(isValidTaxonomyAttributes('electronics-smartphones', { brand: 'Samsung', model: 'Galaxy S24', storage: '128GB' })).toBe(true)
    expect(isValidTaxonomyAttributes('electronics-smartphones', { storage: '2TB' })).toBe(false)
    expect(isValidTaxonomyAttributes('electronics-smartphones', { unknownField: 'value' })).toBe(false)
  })
})

describe('discovery ranking', () => {
  it('prioritises matching category and coarse locality while returning explanations', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'far', county: 'Jinja', area: 'Central' }),
      candidate({ id: 'near', county: 'Kampala', area: 'Ntinda' }),
    ], { now, category: 'electronics', county: 'Kampala', area: 'Ntinda' })
    expect(result[0]?.candidate.id).toBe('near')
    expect(result[0]?.reasons).toContain('Available near you')
  })

  it('uses recent daily views instead of lifetime views when available', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'old-views', viewCount: 50000, views7d: 0, callClicks7d: 0, whatsappClicks7d: 0, shareClicks7d: 0 }),
      candidate({ id: 'recent-views', viewCount: 10, views7d: 500, callClicks7d: 0, whatsappClicks7d: 0, shareClicks7d: 0 }),
    ], { now })
    expect(result[0]?.candidate.id).toBe('recent-views')
  })

  it('weights real buyer contacts above passive views', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'views', viewCount: 10000, callClicks7d: 0, whatsappClicks7d: 0, shareClicks7d: 0 }),
      candidate({ id: 'contacts', viewCount: 10, callClicks7d: 8, whatsappClicks7d: 9, shareClicks7d: 0 }),
    ], { now })
    expect(result[0]?.candidate.id).toBe('contacts')
  })

  it('gives underexposed and new shops a bounded boost', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'established', userId: 'seller-old', exposureCount7d: 500 }),
      candidate({ id: 'new', userId: 'seller-new', exposureCount7d: 0, isNewShop: true }),
    ], { now })
    expect(result[0]?.candidate.id).toBe('new')
  })

  it('excludes caller-specified IDs, applies query relevance and caps results', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'match' }),
      candidate({ id: 'unrelated', title: 'Fresh tomatoes', description: 'Red tomatoes' }),
      candidate({ id: 'excluded' }),
    ], { now, query: 'Samsung smartphone', excludeListingIds: ['excluded'], limit: 1 })
    expect(result).toHaveLength(1)
    expect(result[0]?.candidate.id).toBe('match')
  })

  it('keeps paginated result sets intact beyond the first 100 candidates', () => {
    const candidates = Array.from({ length: 125 }, (_, index) => candidate({ id: `listing-${index}` }))
    const result = rankDiscoveryCandidates(candidates, { now, limit: candidates.length })
    expect(result).toHaveLength(125)
    expect(result.slice(100, 105)).toHaveLength(5)
  })

  it('interleaves sellers when scores are comparable', () => {
    const result = rankDiscoveryCandidates([
      candidate({ id: 'a1', userId: 'seller-a' }),
      candidate({ id: 'a2', userId: 'seller-a' }),
      candidate({ id: 'b1', userId: 'seller-b' }),
    ], { now, limit: 3 })
    expect(result.slice(0, 2).map((item) => item.candidate.userId)).toEqual(['seller-a', 'seller-b'])
  })
})



describe('shop niche intelligence', () => {
  const nicheNow = new Date('2026-12-17T00:00:00.000Z')
  const buyer = buildBuyerAffinityProfile({
    categoryInterests: [],
    savedProducts: [{
      createdAt: nicheNow,
      affinitySnapshot: createBuyerAffinitySnapshot({
        category: 'electronics',
        taxonomyId: 'electronics-smartphones',
        brand: 'Samsung',
        model: 'Galaxy A54',
        attributes: { storage: '256GB' },
      }),
    }],
    followedShopIds: [],
    now: nicheNow,
  })

  it('models several independent catalogue niches for one multi-category shop', () => {
    const profiles = buildShopNicheProfiles([
      { userId: 'specialist', taxonomyId: 'electronics-smartphones', category: 'electronics', listingCount: 8 },
      { userId: 'specialist', taxonomyId: 'electronics-computers', category: 'electronics', listingCount: 2 },
      { userId: 'general', taxonomyId: 'electronics-smartphones', category: 'electronics', listingCount: 2 },
      { userId: 'general', taxonomyId: 'electronics-accessories', category: 'electronics', listingCount: 9 },
      { userId: 'other', taxonomyId: 'electronics-computers', category: 'electronics', listingCount: 10 },
    ])

    const smartphone = {
      userId: 'specialist',
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
    }
    const specialistScore = scoreShopNicheAffinity(smartphone, buyer, profiles).score
    const generalScore = scoreShopNicheAffinity({
      ...smartphone,
      userId: 'general',
    }, buyer, profiles).score
    const unrelatedSubsetScore = scoreShopNicheAffinity({
      ...smartphone,
      taxonomyId: 'electronics-computers',
    }, buyer, profiles).score

    expect(specialistScore).toBeGreaterThan(generalScore)
    expect(generalScore).toBeGreaterThan(unrelatedSubsetScore)
  })


  it('does not infer a shop niche from one isolated offer', () => {
    const profiles = buildShopNicheProfiles([
      { userId: 'mixed-shop', taxonomyId: 'electronics-smartphones', category: 'electronics', listingCount: 1 },
      { userId: 'mixed-shop', taxonomyId: 'electronics-accessories', category: 'electronics', listingCount: 5 },
      { userId: 'mixed-shop', taxonomyId: 'home-appliances', category: 'home-kitchen', listingCount: 4 },
    ])
    const result = scoreShopNicheAffinity({
      userId: 'mixed-shop',
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
    }, buyer, profiles)

    expect(result.score).toBe(0)
    expect(result.evidence).toBe('unknown')
  })

  it('uses the full active catalogue denominator, not only retained niche rows', () => {
    const sameShare = buildShopNicheProfiles([
      {
        userId: 'shop',
        taxonomyId: 'electronics-smartphones',
        category: 'electronics',
        listingCount: 8,
        totalOfferCount: 10,
      },
    ])
    const dilutedShare = buildShopNicheProfiles([
      {
        userId: 'shop',
        taxonomyId: 'electronics-smartphones',
        category: 'electronics',
        listingCount: 8,
        totalOfferCount: 100,
      },
    ])
    const item = {
      userId: 'shop',
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
    }

    const stronger = scoreShopNicheAffinity(item, buyer, sameShare).score
    const weaker = scoreShopNicheAffinity(item, buyer, dilutedShare).score

    expect(stronger).toBeGreaterThan(weaker)
  })

  it('does not treat a declared shop category as strong proof of a niche', () => {
    const profiles = buildShopNicheProfiles([], new Map([['new-shop', 'electronics']]))
    const result = scoreShopNicheAffinity({
      userId: 'new-shop',
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
    }, buyer, profiles)

    expect(result.evidence).toBe('declared-category')
    expect(result.score).toBeLessThanOrEqual(0.2)
  })

  it('adds shop specialization without replacing product-level affinity', () => {
    const profiles = buildShopNicheProfiles([
      { userId: 'specialist', taxonomyId: 'electronics-smartphones', category: 'electronics', listingCount: 8 },
      { userId: 'specialist', taxonomyId: 'electronics-computers', category: 'electronics', listingCount: 2 },
    ])
    const ranked = rankDiscoveryCandidates([
      candidate({ userId: 'specialist', taxonomyId: 'electronics-smartphones' }),
    ], {
      now: nicheNow,
      buyerProfile: buyer,
      shopNicheProfiles: profiles,
    })[0]!

    expect(ranked.scoreBreakdown.shopNiche).toBeGreaterThan(0)
    expect(ranked.scoreBreakdown.personalisation).toBeGreaterThan(ranked.scoreBreakdown.shopNiche)
    expect(ranked.reasons).toContain('From a shop with a strong match in this product niche')
  })

  it('does not apply a shop catalogue niche to request listings', () => {
    const profiles = buildShopNicheProfiles([
      { userId: 'specialist', taxonomyId: 'electronics-smartphones', category: 'electronics', listingCount: 8 },
    ])
    const ranked = rankDiscoveryCandidates([
      candidate({ userId: 'specialist', type: 'REQUEST', taxonomyId: 'electronics-smartphones' }),
    ], {
      now: nicheNow,
      buyerProfile: buyer,
      shopNicheProfiles: profiles,
    })[0]!

    expect(ranked.scoreBreakdown.shopNiche).toBe(0)
  })
})

describe('availability, service fit and commerce outcomes', () => {
  it('rewards explicit in-stock status and matching declared service coverage only modestly', () => {
    const covered = scoreServiceFit(candidate({
      taxonomyId: 'transport-delivery',
      availabilityStatus: 'IN_STOCK',
      attributes: { serviceArea: 'Kampala, Wakiso' },
    }), { area: 'Wakiso', county: 'Wakiso' })
    const unconfirmed = scoreServiceFit(candidate({
      taxonomyId: 'transport-delivery',
      availabilityStatus: 'UNKNOWN',
      attributes: { serviceArea: 'Kampala, Wakiso' },
    }), { area: 'Ntinda', county: 'Kampala' })
    const outOfStock = scoreServiceFit(candidate({
      availabilityStatus: 'OUT_OF_STOCK',
    }), { area: 'Ntinda', county: 'Kampala' })

    const genericProduct = scoreServiceFit(candidate({
      taxonomyId: 'electronics-smartphones',
      availabilityStatus: 'IN_STOCK',
      attributes: { serviceArea: 'Ntinda' },
    }), { area: 'Ntinda', county: 'Kampala' })

    expect(covered).toBe(0.8)
    expect(unconfirmed).toBe(0.35)
    expect(outOfStock).toBeLessThan(0)
    // A similarly named but taxonomy-undefined attribute cannot assert service coverage.
    expect(genericProduct).toBe(0.3)
  })

  it('weights buyer-confirmed purchases above authenticated enquiries and caps outcome evidence', () => {
    const none = scoreDiscoveryOutcomeEvidence({})
    const enquiry = scoreDiscoveryOutcomeEvidence({ authenticatedEnquiries90d: 1, buyerConfirmedSales90d: 0 })
    const sale = scoreDiscoveryOutcomeEvidence({ authenticatedEnquiries90d: 0, buyerConfirmedSales90d: 1 })
    const saturated = scoreDiscoveryOutcomeEvidence({ authenticatedEnquiries90d: 10000, buyerConfirmedSales90d: 10000 })

    expect(none).toBe(0)
    expect(sale).toBeGreaterThan(enquiry)
    expect(saturated).toBeLessThanOrEqual(1.6)
  })

  it('includes commerce outcomes as a separate, bounded ranking component', () => {
    const ranked = rankDiscoveryCandidates([
      candidate({ id: 'no-outcome' }),
      candidate({ id: 'verified-outcome', authenticatedEnquiries90d: 4, buyerConfirmedSales90d: 2 }),
    ], { now, operationalSignalsEnabled: true })
    const outcome = ranked.find((item) => item.candidate.id === 'verified-outcome')!
    const baseline = ranked.find((item) => item.candidate.id === 'no-outcome')!

    expect(outcome.scoreBreakdown.outcomeEvidence).toBeGreaterThan(0)
    expect(outcome.score - baseline.score).toBeGreaterThan(0)
  })

  it('keeps availability and outcome additions disabled outside Pulse', () => {
    const ranked = rankDiscoveryCandidates([
      candidate({
        id: 'operational-signals',
        availabilityStatus: 'IN_STOCK',
        attributes: { serviceArea: 'Ntinda' },
        authenticatedEnquiries90d: 8,
        buyerConfirmedSales90d: 3,
      }),
    ], { now })
    expect(ranked[0]!.scoreBreakdown.serviceFit).toBe(0)
    expect(ranked[0]!.scoreBreakdown.outcomeEvidence).toBe(0)
  })
  it('never applies seller availability or conversion evidence to buyer REQUEST listings', () => {
    const ranked = rankDiscoveryCandidates([
      candidate({
        id: 'buyer-request',
        type: 'REQUEST',
        availabilityStatus: 'IN_STOCK',
        attributes: { serviceArea: 'Ntinda' },
        authenticatedEnquiries90d: 8,
        buyerConfirmedSales90d: 3,
      }),
    ], { now, operationalSignalsEnabled: true })
    expect(ranked[0]!.scoreBreakdown.serviceFit).toBe(0)
    expect(ranked[0]!.scoreBreakdown.outcomeEvidence).toBe(0)
    expect(ranked[0]!.reasons).not.toContain('Marked in stock')
    expect(ranked[0]!.reasons).not.toContain('Buyers have confirmed purchases from this listing')
  })
})

describe('buyer affinity personalisation', () => {
  const affinityNow = new Date('2026-12-17T00:00:00.000Z')
  const savedPhone = {
    affinitySnapshot: createBuyerAffinitySnapshot({
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
      shopOwnerId: 'seller-1',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB', ram: '8GB', condition: 'USED', tags: ['ignored'], verified: true },
      price: 450000,
      currency: 'UGX',
      unit: 'piece',
    }),
  }

  it('matches existing category, brand, model and structured product details', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [{
        category: 'electronics',
        score: 12,
        lastSelectedAt: affinityNow,
      }],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const result = scoreBuyerAffinity(candidate({
      category: 'electronics',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
    }), profile)

    expect(result.score).toBeGreaterThan(2)
    expect(result.reasons).toContain('Matches categories you have explored')
    expect(result.reasons).toContain('Similar to products you have saved')
  })

  it('caps the combined affinity adjustment across all dimensions', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [{ category: 'electronics', score: 100, lastSelectedAt: affinityNow }],
      savedProducts: Array.from({ length: 40 }, () => ({
        ...savedPhone,
        createdAt: affinityNow,
      })),
      followedShopIds: ['seller-1'],
      now: affinityNow,
    })
    const result = scoreBuyerAffinity(candidate({
      category: 'electronics',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB', ram: '8GB', condition: 'USED' },
    }), profile)

    expect(result.score).toBe(7)
  })

  it('does not let long-term affinity override an explicit search or category choice', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [{ category: 'electronics', score: 15, lastSelectedAt: affinityNow }],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: ['seller-1'],
      now: affinityNow,
    })
    const item = candidate({
      category: 'electronics',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
    })
    const queryRank = rankDiscoveryCandidates([item], {
      now: affinityNow,
      query: 'Samsung Galaxy',
      buyerProfile: profile,
    })[0]!
    const categoryRank = rankDiscoveryCandidates([item], {
      now: affinityNow,
      category: 'electronics',
      buyerProfile: profile,
    })[0]!

    expect(queryRank.scoreBreakdown.personalisation).toBe(0)
    expect(categoryRank.scoreBreakdown.personalisation).toBe(0)
  })

  it('lets saved-product signals decay with a 45-day half-life', () => {
    const recent = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const older = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{
        ...savedPhone,
        createdAt: new Date(affinityNow.getTime() - 45 * 86_400_000),
      }],
      followedShopIds: [],
      now: affinityNow,
    })
    const item = candidate({ brand: 'Samsung', model: 'Galaxy A54', attributes: { storage: '256GB' } })

    expect(scoreBuyerAffinity(item, recent).score).toBeCloseTo(scoreBuyerAffinity(item, older).score * 2)
  })

  it('keeps a followed-shop signal small and bounded', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [],
      followedShopIds: ['seller-followed'],
      now: affinityNow,
    })
    const followed = scoreBuyerAffinity(candidate({ userId: 'seller-followed' }), profile)
    const other = scoreBuyerAffinity(candidate({ userId: 'seller-other' }), profile)

    expect(followed.score).toBeCloseTo(0.9)
    expect(followed.score - other.score).toBeLessThanOrEqual(0.9)
    expect(followed.reasons).toContain('From a shop you follow')
  })

  it('remembers the shop that supplied an explicitly saved product', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const savedShop = scoreBuyerAffinity(candidate({
      userId: 'seller-1',
      category: 'home-kitchen',
      taxonomyId: 'home-appliances',
    }), profile)
    const otherShop = scoreBuyerAffinity(candidate({
      userId: 'seller-other',
      category: 'home-kitchen',
      taxonomyId: 'home-appliances',
    }), profile)

    expect(savedShop.score - otherShop.score).toBeCloseTo(0.35)
    expect(savedShop.reasons).toContain('From a shop where you saved a product')
  })

  it('uses price anchors only within the same taxonomy, currency and selling unit', () => {
    const snapshot = createBuyerAffinitySnapshot({
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    })
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ affinitySnapshot: snapshot, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const match = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    }), profile).score
    const doublePrice = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: 500000,
      currency: 'UGX',
      unit: 'piece',
    }), profile).score
    const otherUnit = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: 250000,
      currency: 'UGX',
      unit: 'box',
    }), profile).score
    const otherNiche = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-computers',
      brand: null,
      model: null,
      attributes: null,
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    }), profile).score

    expect(match).toBeGreaterThan(doublePrice)
    expect(match).toBeGreaterThan(otherUnit)
    expect(match).toBeGreaterThan(otherNiche)
    expect(match).toBeGreaterThan(1)
  })

  it('does not infer model, facet or price matches without a taxonomy leaf', () => {
    const snapshot = createBuyerAffinitySnapshot({
      category: 'electronics',
      taxonomyId: null,
      brand: null,
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    })
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ affinitySnapshot: snapshot, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const broadCandidate = candidate({
      taxonomyId: null,
      brand: null,
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    })
    const noSubsetEvidence = candidate({
      taxonomyId: null,
      brand: null,
      model: null,
      attributes: null,
      price: null,
      currency: 'UGX',
      unit: 'piece',
    })
    const exactLeafCandidate = candidate({
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    })

    expect(scoreBuyerAffinity(broadCandidate, profile).score).toBe(scoreBuyerAffinity(noSubsetEvidence, profile).score)
    expect(scoreBuyerAffinity(exactLeafCandidate, profile).score).toBeCloseTo(scoreBuyerAffinity(noSubsetEvidence, profile).score)
    expect(profile.priceAnchors.size).toBe(0)
  })

  it('lets saved price preference decay with the age of its evidence', () => {
    const snapshot = createBuyerAffinitySnapshot({
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: 250000,
      currency: 'UGX',
      unit: 'piece',
    })
    const freshProfile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ affinitySnapshot: snapshot, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const staleAt = new Date(affinityNow.getTime() - 80 * 24 * 60 * 60 * 1000)
    const staleProfile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ affinitySnapshot: snapshot, createdAt: staleAt }],
      followedShopIds: [],
      now: affinityNow,
    })
    const candidateWithoutPrice = candidate({
      taxonomyId: 'electronics-smartphones',
      brand: null,
      model: null,
      attributes: null,
      price: null,
      unit: 'piece',
    })
    const candidateWithPrice = { ...candidateWithoutPrice, price: 250000 }
    const freshPriceEffect = scoreBuyerAffinity(candidateWithPrice, freshProfile).score
      - scoreBuyerAffinity(candidateWithoutPrice, freshProfile).score
    const stalePriceEffect = scoreBuyerAffinity(candidateWithPrice, staleProfile).score
      - scoreBuyerAffinity(candidateWithoutPrice, staleProfile).score

    expect(freshPriceEffect).toBeGreaterThan(stalePriceEffect)
    expect(stalePriceEffect).toBeGreaterThan(0)
  })

  it('uses a buyer-confirmed completed purchase as a small shop relationship signal', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [],
      followedShopIds: [],
      confirmedShopIds: ['seller-confirmed'],
      now: affinityNow,
    })
    const confirmed = scoreBuyerAffinity(candidate({ userId: 'seller-confirmed' }), profile)
    const unfamiliar = scoreBuyerAffinity(candidate({ userId: 'seller-other' }), profile)

    expect(confirmed.score - unfamiliar.score).toBeCloseTo(0.75)
    expect(confirmed.reasons).toContain('A shop where you previously confirmed a purchase')
  })

  it('does not change the ranker when the buyer has no affinity evidence', () => {
    const emptyProfile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [],
      followedShopIds: [],
      now: affinityNow,
    })
    const baseline = rankDiscoveryCandidates([candidate()], { now: affinityNow })[0]!
    const personalised = rankDiscoveryCandidates([candidate()], {
      now: affinityNow,
      buyerProfile: emptyProfile,
    })[0]!

    expect(personalised.score).toBe(baseline.score)
    expect(personalised.scoreBreakdown.personalisation).toBe(0)
  })

  it('ignores boolean and array attributes rather than treating them as buyer preferences', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const result = scoreBuyerAffinity(candidate({
      userId: 'seller-other',
      category: 'home-kitchen',
      taxonomyId: 'home-appliances',
      attributes: { tags: ['Samsung'], verified: true },
    }), profile)

    expect(result.score).toBe(0)
  })

  it('uses the saved-time snapshot instead of mutable current listing fields', () => {
    const savedSnapshot = createBuyerAffinitySnapshot({
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
    })
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ createdAt: affinityNow, affinitySnapshot: savedSnapshot }],
      followedShopIds: [],
      now: affinityNow,
    })

    const originallySaved = scoreBuyerAffinity(candidate({
      category: 'electronics',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
    }), profile)
    const merchantEdited = scoreBuyerAffinity(candidate({
      userId: 'seller-other',
      category: 'home-kitchen',
      taxonomyId: 'home-appliances',
      brand: 'Other',
      model: 'Changed listing',
      attributes: { material: 'wood' },
    }), profile)

    expect(originallySaved.score).toBeGreaterThan(0)
    expect(merchantEdited.score).toBe(0)
  })

  it('does not infer buyer affinities from legacy saves without a feature snapshot', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ createdAt: affinityNow, affinitySnapshot: null }],
      followedShopIds: [],
      now: affinityNow,
    })

    expect(scoreBuyerAffinity(candidate({
      category: 'electronics',
      brand: 'Samsung',
      model: 'Galaxy A54',
      attributes: { storage: '256GB' },
    }), profile).score).toBe(0)
  })

  it('bounds and normalises the product features stored in a snapshot', () => {
    const attributes = Object.fromEntries(
      Array.from({ length: 40 }, (_, index) => [`feature${index}`, `Value ${index}`]),
    )
    const snapshot = createBuyerAffinitySnapshot({
      category: ' Electronics ',
      taxonomyId: 'electronics-smartphones',
      brand: 'SAMSUNG',
      model: 'Galaxy A54',
      attributes,
    })

    expect(snapshot.category).toBe('electronics')
    expect(snapshot.taxonomyId).toBe('electronics-smartphones')
    expect(snapshot.brand).toBe('samsung')
    expect(snapshot.version).toBe(4)
    expect(snapshot.priceAmount).toBeNull()
    expect(snapshot.currency).toBe('UGX')
    expect(snapshot.unit).toBeNull()
    expect(snapshot.attributes).toHaveLength(32)
    expect(snapshot.attributes[0]).toBe('feature0:value 0')
  })

  it('propagates a niche preference to siblings more weakly than to the exact leaf', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const exact = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-smartphones',
      category: 'electronics',
    }), profile).score
    const sibling = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-feature-phones',
      category: 'electronics',
    }), profile).score
    const differentSubset = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-computers',
      category: 'electronics',
    }), profile).score

    expect(exact).toBeGreaterThan(sibling)
    expect(sibling).toBeGreaterThan(differentSubset)
  })

  it('keeps product facets scoped to their taxonomy leaf', () => {
    const profile = buildBuyerAffinityProfile({
      categoryInterests: [],
      savedProducts: [{ ...savedPhone, createdAt: affinityNow }],
      followedShopIds: [],
      now: affinityNow,
    })
    const phone = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-smartphones',
      attributes: { storage: '256GB' },
    }), profile)
    const laptop = scoreBuyerAffinity(candidate({
      taxonomyId: 'electronics-computers',
      attributes: { storage: '256GB' },
    }), profile)

    expect(phone.score).toBeGreaterThan(laptop.score)
    expect(laptop.reasons).not.toContain('Similar to products you have saved')
  })
})

// Synthetic, human-reviewed Uganda-style fixtures. These are invented catalogue
// records, not copied from buyer accounts or production listing data.
const benchmarkNow = new Date('2026-11-17T12:00:00.000Z')
function benchmarkCandidate(
  id: string,
  userId: string,
  category: string,
  title: string,
  county: string,
  area: string,
  ageHours: number,
  signals: Record<string, unknown> = {},
) {
  const refreshedAt = new Date(benchmarkNow.getTime() - ageHours * 60 * 60 * 1000)
  return candidate({
    id,
    userId,
    category,
    title,
    description: null,
    county,
    area,
    publishedAt: refreshedAt,
    refreshedAt,
    viewCount: 0,
    callClicks7d: 0,
    whatsappClicks7d: 0,
    shareClicks7d: 0,
    exposureCount7d: 0,
    isNewShop: false,
    ...signals,
  })
}

function precisionAtK(results: ReturnType<typeof rankDiscoveryCandidates>, relevantIds: Set<string>, k: number): number {
  const top = results.slice(0, k)
  return top.length === 0 ? 0 : top.filter((item) => relevantIds.has(item.candidate.id)).length / top.length
}

function ndcgAtK(results: ReturnType<typeof rankDiscoveryCandidates>, relevantIds: Set<string>, k: number): number {
  const gain = (position: number) => 1 / Math.log2(position + 2)
  const top = results.slice(0, k)
  const dcg = top.reduce((sum, item, index) => sum + (relevantIds.has(item.candidate.id) ? gain(index) : 0), 0)
  const idealLength = Math.min(k, relevantIds.size, results.length)
  const ideal = Array.from({ length: idealLength }, (_, index) => gain(index)).reduce((sum, value) => sum + value, 0)
  return ideal === 0 ? 0 : dcg / ideal
}

describe('Pulse P1 baseline benchmark (synthetic catalogue)', () => {
  it('keeps Kampala produce/category/locality results relevant in the top five', () => {
    const items = [
      benchmarkCandidate('matooke-kalerwe', 'seller-a', 'farm-produce', 'Fresh matooke bunches', 'Kampala', 'Kalerwe', 2, {
        viewCount: 6, callClicks7d: 1, whatsappClicks7d: 3, shareClicks7d: 1, exposureCount7d: 2,
      }),
      benchmarkCandidate('tomatoes-kalerwe', 'seller-a', 'farm-produce', 'Fresh tomatoes', 'Kampala', 'Kalerwe', 3, {
        viewCount: 1, exposureCount7d: 3,
      }),
      benchmarkCandidate('dodo-wandegeya', 'seller-b', 'farm-produce', 'Fresh dodo greens', 'Kampala', 'Wandegeya', 24, {
        viewCount: 10, whatsappClicks7d: 2, exposureCount7d: 1,
      }),
      benchmarkCandidate('bananas-ntinda', 'seller-c', 'farm-produce', 'Sweet bananas', 'Kampala', 'Ntinda', 3, {
        isNewShop: true,
      }),
      benchmarkCandidate('matooke-masaka', 'seller-d', 'farm-produce', 'Matooke bunches', 'Masaka', 'Masaka Central', 1, {
        viewCount: 30, callClicks7d: 2, whatsappClicks7d: 5, exposureCount7d: 3,
      }),
      benchmarkCandidate('rice-jinja', 'seller-f', 'farm-produce', 'Rice bag', 'Jinja', 'Main Street', 10, {
        viewCount: 5, whatsappClicks7d: 1, exposureCount7d: 2,
      }),
      benchmarkCandidate('phone-kalerwe', 'seller-e', 'electronics', 'Samsung phone', 'Kampala', 'Kalerwe', 0.5, {
        viewCount: 250, callClicks7d: 3, whatsappClicks7d: 10, shareClicks7d: 2, exposureCount7d: 100,
      }),
    ]
    const relevant = new Set(['matooke-kalerwe', 'tomatoes-kalerwe', 'dodo-wandegeya', 'bananas-ntinda', 'matooke-masaka', 'rice-jinja'])
    const results = rankDiscoveryCandidates(items, {
      now: benchmarkNow, category: 'farm-produce', county: 'Kampala', area: 'Kalerwe', limit: 5,
    })
    expect(precisionAtK(results, relevant, 5)).toBeGreaterThanOrEqual(0.9)
    expect(ndcgAtK(results, relevant, 5)).toBeGreaterThanOrEqual(0.9)
    expect(new Set(results.slice(0, 5).map((item) => item.candidate.userId)).size).toBeGreaterThanOrEqual(4)
  })

  it('keeps relevant electronics above an unrelated high-engagement listing', () => {
    const items = [
      benchmarkCandidate('galaxy-ntinda', 'seller-a', 'electronics', 'Samsung Galaxy phone', 'Kampala', 'Ntinda', 2, {
        viewCount: 10, callClicks7d: 1, whatsappClicks7d: 2, exposureCount7d: 2, isNewShop: true,
      }),
      benchmarkCandidate('charger-ntinda', 'seller-a', 'electronics', 'USB-C charger', 'Kampala', 'Ntinda', 1, {}),
      benchmarkCandidate('laptop-ntinda', 'seller-b', 'electronics', 'HP laptop', 'Kampala', 'Ntinda', 24, {
        viewCount: 10, callClicks7d: 2, whatsappClicks7d: 3, exposureCount7d: 8,
      }),
      benchmarkCandidate('tablet-ntinda', 'seller-f', 'electronics', 'Android tablet', 'Kampala', 'Ntinda', 12, {
        isNewShop: true,
      }),
      benchmarkCandidate('phone-mukono', 'seller-d', 'electronics', 'Tecno phone', 'Mukono', 'Mukono', 0.5, {
        viewCount: 50, callClicks7d: 3, whatsappClicks7d: 7, exposureCount7d: 4,
      }),
      benchmarkCandidate('tv-kampala', 'seller-c', 'electronics', 'Smart television', 'Kampala', 'Central', 5, {
        viewCount: 20, callClicks7d: 1, whatsappClicks7d: 1, exposureCount7d: 20,
      }),
      benchmarkCandidate('shoes-ntinda', 'seller-e', 'fashion-clothing', "Men's shoes", 'Kampala', 'Ntinda', 0.5, {
        viewCount: 900, callClicks7d: 10, whatsappClicks7d: 12, shareClicks7d: 8,
      }),
    ]
    const relevant = new Set(['galaxy-ntinda', 'charger-ntinda', 'laptop-ntinda', 'tablet-ntinda', 'phone-mukono', 'tv-kampala'])
    const results = rankDiscoveryCandidates(items, {
      now: benchmarkNow, category: 'electronics', county: 'Kampala', area: 'Ntinda', limit: 5,
    })
    expect(precisionAtK(results, relevant, 5)).toBe(1)
    expect(ndcgAtK(results, relevant, 5)).toBeGreaterThanOrEqual(0.9)
  })

  it('keeps exposure fairness bounded and returns repeatable results', () => {
    const items = [
      benchmarkCandidate('new-shop-item', 'seller-new', 'farm-produce', 'Fresh oranges', 'Kampala', 'Kalerwe', 2, {
        isNewShop: true, exposureCount7d: 0,
      }),
      benchmarkCandidate('established-item', 'seller-established', 'farm-produce', 'Fresh avocados', 'Kampala', 'Kalerwe', 2, {
        exposureCount7d: 500,
      }),
    ]
    const context = { now: benchmarkNow, category: 'farm-produce', county: 'Kampala', area: 'Kalerwe', limit: 2, rotationBucket: 20261117 }
    const first = rankDiscoveryCandidates(items, context)
    const second = rankDiscoveryCandidates(items, context)
    expect(first.map((item) => item.candidate.id)).toEqual(second.map((item) => item.candidate.id))
    const newItem = first.find((item) => item.candidate.id === 'new-shop-item')!
    const establishedItem = first.find((item) => item.candidate.id === 'established-item')!
    expect(newItem.scoreBreakdown.exposureBalance).toBeGreaterThan(establishedItem.scoreBreakdown.exposureBalance)
    expect(newItem.scoreBreakdown.exposureBalance - establishedItem.scoreBreakdown.exposureBalance).toBeLessThanOrEqual(10)
  })

  it('keeps experimental Pulse ranking fail-closed unless the exact opt-in value is set', () => {
    expect(isPulseRankingEnabled({})).toBe(false)
    expect(isPulseRankingEnabled({ PULSE_RANKING_ENABLED: 'false' })).toBe(false)
    expect(isPulseRankingEnabled({ PULSE_RANKING_ENABLED: 'TRUE' })).toBe(false)
    expect(isPulseRankingEnabled({ PULSE_RANKING_ENABLED: ' true ' })).toBe(false)
    expect(isPulseRankingEnabled({ PULSE_RANKING_ENABLED: 'true' })).toBe(true)
  })

  it('requires both Pulse and buyer-personalisation flags to be exactly enabled', () => {
    expect(isBuyerPersonalisationEnabled({})).toBe(false)
    expect(isBuyerPersonalisationEnabled({ BUYER_PERSONALISATION_ENABLED: 'true' })).toBe(false)
    expect(isBuyerPersonalisationEnabled({ PULSE_RANKING_ENABLED: 'true' })).toBe(false)
    expect(isBuyerPersonalisationEnabled({
      PULSE_RANKING_ENABLED: 'true',
      BUYER_PERSONALISATION_ENABLED: 'TRUE',
    })).toBe(false)
    expect(isBuyerPersonalisationEnabled({
      PULSE_RANKING_ENABLED: 'true',
      BUYER_PERSONALISATION_ENABLED: 'true',
    })).toBe(true)
  })
})
