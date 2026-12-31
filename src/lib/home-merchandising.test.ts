// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { composeHomeMerchandising, homeAvailabilityMessage, scoreHomeMerchandising, type HomeRankedCandidate } from './home-merchandising'

const now = new Date('2026-12-30T09:00:00.000Z')
function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: 'listing-0001', userId: 'shop-0001', title: 'Fresh tomatoes 5 kg', category: 'farm-produce',
    description: 'Fresh tomatoes harvested this week, sold in clear five kilogram quantities.',
    taxonomyId: 'produce-tomatoes', brand: null, model: null, attributes: { grade: 'fresh', origin: 'local' },
    hasPhoto: true, price: 12000, currency: 'UGX', unit: 'kg',
    availabilityStatus: 'IN_STOCK', availabilityUpdatedAt: new Date(now.getTime() - 3600000),
    refreshedAt: new Date(now.getTime() - 7200000), publishedAt: new Date(now.getTime() - 86400000),
    sellerAgeDays: 20, sellerImpressions7d: 0, buyerConfirmedSales90d: 0, buyerIntentScore: 0, relationshipScore: 0,
    ...overrides,
  }
}
function ranked(id: string, userId: string, overrides: Partial<HomeRankedCandidate<{id:string;userId:string;productKey?:string|null}>> = {}) {
  return {
    candidate: { id, userId }, baseScore: 1, homeScore: 0.7, heroScore: 0.7, explorationScore: 0.75, heroEligible: false,
    opportunityDeficit: 0.5, availabilityKind: 'UNKNOWN' as const, availabilityStatus: 'UNKNOWN' as const,
    features: { intentFit: 0.5, preferenceFit: 0.5, availabilityConfidence: 0.4, fulfilmentSuitability: 0.5,
      valueClarity: 0.7, informationQuality: 0.6, merchantEvidence: 0.5, freshness: 0.8, novelty: 0.7 },
    ...overrides,
  }
}
describe('African-aware home and hero merchandising', () => {
  it('uses versioned starting policy weights which each sum to one', async () => {
    const policy = await import('./home-merchandising')
    expect(policy.HOME_MERCHANDISING_POLICY_VERSION).toBe('african-home-v1')
    expect(policy.HERO_MERCHANDISING_POLICY_VERSION).toBe('african-hero-v1')
    expect(Object.values(policy.HOME_SURFACE_WEIGHTS).reduce((a,b)=>a+b,0)).toBeCloseTo(1)
    expect(Object.values(policy.HERO_SURFACE_WEIGHTS).reduce((a,b)=>a+b,0)).toBeCloseTo(1)
  })
  it('keeps unknown availability unknown and lower confidence than a fresh seller report', () => {
    const fresh = scoreHomeMerchandising(candidate(), { now, personalization: false })
    const unknown = scoreHomeMerchandising(candidate({ availabilityStatus:'UNKNOWN', availabilityUpdatedAt:null }), { now, personalization:false })
    expect(fresh.availabilityKind).toBe('FRESH')
    expect(unknown.availabilityKind).toBe('UNKNOWN')
    expect(unknown.features.availabilityConfidence).toBeLessThan(fresh.features.availabilityConfidence)
    expect(homeAvailabilityMessage(candidate({ availabilityStatus:'UNKNOWN', availabilityUpdatedAt:null }), now)).toContain('not been confirmed')
  })
  it('suppresses confirmed out-of-stock candidates from the hero', () => {
    const score = scoreHomeMerchandising(candidate({ availabilityStatus:'OUT_OF_STOCK' }), { now })
    expect(score.heroEligible).toBe(false)
    expect(score.features.availabilityConfidence).toBe(0)
  })
  it('scores declared price-basis clarity, not cheapness or claimed discounts', () => {
    const low = scoreHomeMerchandising(candidate({ price:1000 }), { now })
    const high = scoreHomeMerchandising(candidate({ price:900000 }), { now })
    expect(low.features.valueClarity).toBe(high.features.valueClarity)
  })
  it('uses fifth-slot opens and uncertainty as a bounded exploration signal', () => {
    const unseen = scoreHomeMerchandising(candidate({ spotlightImpressions7d: 0, spotlightOpens7d: 0 }), { now })
    const clickedBeforeImpression = scoreHomeMerchandising(candidate({ spotlightImpressions7d: 0, spotlightOpens7d: 1 }), { now })
    const establishedAverage = scoreHomeMerchandising(candidate({ spotlightImpressions7d: 120, spotlightOpens7d: 6 }), { now })
    const manyViewsFewOpens = scoreHomeMerchandising(candidate({ spotlightImpressions7d: 120, spotlightOpens7d: 1 }), { now })
    expect(unseen.homeScore).toBeCloseTo(establishedAverage.homeScore)
    expect(clickedBeforeImpression.explorationScore).toBeGreaterThan(unseen.explorationScore)
    expect(unseen.explorationScore).toBeGreaterThan(establishedAverage.explorationScore)
    expect(establishedAverage.explorationScore).toBeGreaterThan(manyViewsFewOpens.explorationScore)
    expect(clickedBeforeImpression.explorationScore - clickedBeforeImpression.homeScore).toBeLessThanOrEqual(0.095)
  })
  it('keeps fulfilment neutral without explicit serviceability evidence', () => {
    const score = scoreHomeMerchandising(candidate(), { now })
    expect(score.features.fulfilmentSuitability).toBe(0.5)
  })
  it('does not allow exposure opportunity to overwhelm a stronger relevant product', () => {
    const strong = ranked('strong-listing','shop-a',{homeScore:0.9,opportunityDeficit:0.05})
    const underexposed = ranked('underexposed-listing','shop-b',{homeScore:0.7,opportunityDeficit:1})
    expect(composeHomeMerchandising([underexposed,strong],{limit:2}).items.map(x=>x.candidate.id))
      .toEqual(['strong-listing','underexposed-listing'])
  })
  it('uses underexposure only to break equal relevance scores', () => {
    const result = composeHomeMerchandising([
      ranked('overexposed','shop-a',{opportunityDeficit:0.1}),
      ranked('underexposed','shop-b',{opportunityDeficit:0.9}),
    ],{limit:2})
    expect(result.items[0]?.candidate.id).toBe('underexposed')
  })
  it('keeps a still-valid session hero and falls back when that choice is no longer eligible', () => {
    const preferred = ranked('preferred-hero','shop-a',{heroEligible:true,heroScore:0.8})
    const best = ranked('best-hero','shop-b',{heroEligible:true,heroScore:0.9})
    expect(composeHomeMerchandising([best,preferred],{preferredHeroId:'preferred-hero'}).hero?.candidate.id).toBe('preferred-hero')
    expect(composeHomeMerchandising([best,preferred],{preferredHeroId:'missing'}).hero?.candidate.id).toBe('best-hero')
  })
  it('reserves the fifth visible Spotlight card for a qualified exploration item', () => {
    const candidates = [
      ranked('hero', 'shop-a', { heroEligible: true, heroScore: 0.99, candidate: { id: 'hero', userId: 'shop-a', hasPhoto: true } }),
      ranked('best-1', 'shop-b', { homeScore: 0.94, candidate: { id: 'best-1', userId: 'shop-b', hasPhoto: true } }),
      ranked('best-2', 'shop-c', { homeScore: 0.92, candidate: { id: 'best-2', userId: 'shop-c', hasPhoto: true } }),
      ranked('best-3', 'shop-d', { homeScore: 0.90, candidate: { id: 'best-3', userId: 'shop-d', hasPhoto: true } }),
      ranked('best-4', 'shop-e', { homeScore: 0.86, explorationScore: 0.86, heroEligible: true, candidate: { id: 'best-4', userId: 'shop-e', hasPhoto: true } }),
      ranked('under-seen', 'shop-f', { homeScore: 0.84, explorationScore: 0.93, heroEligible: true, candidate: { id: 'under-seen', userId: 'shop-f', hasPhoto: true } }),
      ranked('irrelevant', 'shop-g', { homeScore: 0.60, explorationScore: 0.99, heroEligible: true, candidate: { id: 'irrelevant', userId: 'shop-g', hasPhoto: true } }),
      ranked('no-photo', 'shop-h', { homeScore: 0.89, explorationScore: 0.99, heroEligible: true, candidate: { id: 'no-photo', userId: 'shop-h', hasPhoto: false } }),
    ]
    const result = composeHomeMerchandising(candidates, { limit: 6, explorationEnabled: true })
    expect(result.items[3]?.candidate.id).toBe('under-seen')
    expect(result.exploration?.candidate.id).toBe('under-seen')
    expect(result.items[3]?.candidate.id).not.toBe('irrelevant')
    expect([result.hero, ...result.items].filter((entry) => entry && entry.candidate.hasPhoto)[4]?.candidate.id).toBe('under-seen')
  })

  it('does not allocate an exploration slot in the control variant', () => {
    const candidates = [
      ranked('hero', 'shop-a', { heroEligible: true, heroScore: 0.99, candidate: { id: 'hero', userId: 'shop-a', hasPhoto: true } }),
      ranked('best-1', 'shop-b', { homeScore: 0.94 }),
      ranked('best-2', 'shop-c', { homeScore: 0.92 }),
      ranked('best-3', 'shop-d', { homeScore: 0.90 }),
      ranked('best-4', 'shop-e', { homeScore: 0.86, heroEligible: true }),
      ranked('under-seen', 'shop-f', { homeScore: 0.84, explorationScore: 0.99, heroEligible: true, candidate: { id: 'under-seen', userId: 'shop-f', hasPhoto: true } }),
    ]
    const result = composeHomeMerchandising(candidates, { limit: 5, explorationEnabled: false })
    expect(result.items[3]?.candidate.id).toBe('best-4')
    expect(result.exploration).toBeNull()
  })

  it('deduplicates canonical products only when an explicit product key exists', () => {
    const first = ranked('listing-a','shop-a',{candidate:{id:'listing-a',userId:'shop-a',productKey:'product-1'}})
    const duplicate = ranked('listing-b','shop-b',{candidate:{id:'listing-b',userId:'shop-b',productKey:'product-1'}})
    const other = ranked('listing-c','shop-c')
    expect(composeHomeMerchandising([first,duplicate,other],{limit:5}).items.map(x=>x.candidate.id)).toEqual(['listing-a','listing-c'])
  })
  it('caps sellers to one placement in the opening four when four shops are available', () => {
    const candidates = [
      ranked('hero','shop-a',{heroEligible:true,heroScore:0.95}),
      ranked('a2','shop-a',{homeScore:0.94}),ranked('b1','shop-b',{homeScore:0.93}),
      ranked('c1','shop-c',{homeScore:0.92}),ranked('d1','shop-d',{homeScore:0.91}),
      ranked('e1','shop-e',{homeScore:0.9}),ranked('f1','shop-f',{homeScore:0.89}),
      ranked('a3','shop-a',{homeScore:0.88}),
    ]
    const result = composeHomeMerchandising(candidates,{limit:7})
    const opening = [result.hero,...result.items.slice(0,3)].filter(Boolean).map(x=>x!.candidate.userId)
    expect(new Set(opening).size).toBe(4)
    expect(result.items.findIndex(x=>x.candidate.id==='a3')).toBeGreaterThanOrEqual(5)
  })
})
