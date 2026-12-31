// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { rankBuyerRecommendations } from './buyer-recommendations'

const now = new Date('2026-12-30T08:00:00.000Z')

function item(id, userId, category, title, overrides = {}) {
  return {
    id,
    userId,
    category,
    title,
    description: '',
    publishedAt: new Date(now.getTime() - 2 * 86_400_000),
    refreshedAt: new Date(now.getTime() - 1 * 86_400_000),
    sellerImpressions7d: 10,
    sellerAgeDays: 500,
    buyerConfirmedSales90d: 0,
    ...overrides,
  }
}

function precisionAtK(results, relevantIds, k) {
  const top = results.slice(0, k)
  return top.length ? top.filter((entry) => relevantIds.has(entry.candidate.id)).length / top.length : 0
}

function ndcgAtK(results, relevantIds, k) {
  const gain = (position) => 1 / Math.log2(position + 2)
  const top = results.slice(0, k)
  const dcg = top.reduce((sum, entry, index) => sum + (relevantIds.has(entry.candidate.id) ? gain(index) : 0), 0)
  const idealLength = Math.min(k, relevantIds.size, results.length)
  const ideal = Array.from({ length: idealLength }, (_, index) => gain(index)).reduce((sum, value) => sum + value, 0)
  return ideal ? dcg / ideal : 0
}

describe('buyer-aware recommendations', () => {
  it('ranks products related to a saved item above unrelated products', () => {
    const profile = {
      savedProducts: [{ category: 'electronics', title: 'Samsung Galaxy A54 smartphone' }],
    }
    const results = rankBuyerRecommendations([
      item('phone-a55', 'shop-a', 'electronics', 'Samsung Galaxy A55 smartphone'),
      item('usb-charger', 'shop-b', 'electronics', 'USB C phone charger'),
      item('matooke', 'shop-c', 'farm-produce', 'Fresh matooke bunches'),
    ], profile, { now, limit: 3 })
    expect(results[0].candidate.id).toBe('phone-a55')
    expect(results[0].reasons).toContain('Similar to a product you saved')
    expect(results.findIndex((entry) => entry.candidate.id === 'matooke')).toBeGreaterThan(0)
  })

  it('uses repeated and recent category interests with a 30-day half-life', () => {
    const recent = {
      categoryInterests: [{ category: 'farm-produce', score: 18, lastSelectedAt: now }],
    }
    const stale = {
      categoryInterests: [{ category: 'farm-produce', score: 18, lastSelectedAt: new Date(now.getTime() - 90 * 86_400_000) }],
    }
    const candidates = [
      item('produce', 'shop-a', 'farm-produce', 'Fresh dodo greens'),
      item('shoes', 'shop-b', 'textiles-clothing', 'Leather shoes'),
    ]
    const recentScores = rankBuyerRecommendations(candidates, recent, { now })
    const staleScores = rankBuyerRecommendations(candidates, stale, { now })
    expect(recentScores[0].candidate.id).toBe('produce')
    expect(recentScores[0].scoreBreakdown.buyerIntent).toBeGreaterThan(staleScores[0].scoreBreakdown.buyerIntent)
    expect(recentScores[0].reasons).toContain('Matches a category you explore')
  })

  it('uses shop follows as an explicit relationship signal', () => {
    const candidates = [
      item('followed', 'shop-followed', 'farm-produce', 'Fresh tomatoes'),
      item('other', 'shop-other', 'farm-produce', 'Fresh tomatoes'),
    ]
    const results = rankBuyerRecommendations(candidates, { followedShopIds: ['shop-followed'] }, { now, limit: 2 })
    expect(results[0].candidate.id).toBe('followed')
    expect(results[0].reasons).toContain('From a shop you follow')
  })

  it('learns from buyer-confirmed purchases without treating enquiries as sales', () => {
    const candidates = [
      item('similar-purchase', 'shop-a', 'electronics', 'Samsung Galaxy smartphone'),
      item('unrelated', 'shop-b', 'home-kitchen', 'Saucepan set'),
    ]
    const profile = {
      confirmedPurchases: [{ category: 'electronics', title: 'Samsung Galaxy A54 phone' }],
      recentEnquiries: [{ category: 'home-kitchen', title: 'Cooking pot' }],
    }
    const results = rankBuyerRecommendations(candidates, profile, { now, limit: 2 })
    const matched = results.find((entry) => entry.candidate.id === 'similar-purchase')
    expect(matched.reasons).toContain('Related to a purchase you confirmed')
    expect(matched.scoreBreakdown.buyerIntent).toBeGreaterThan(0)
  })

  it('uses saved-search terms and categories without recording unsaved raw queries', () => {
    const results = rankBuyerRecommendations([
      item('galaxy', 'shop-a', 'electronics', 'Samsung Galaxy smartphone'),
      item('chair', 'shop-b', 'home-kitchen', 'Wooden chair'),
    ], {
      savedSearches: [{ category: 'electronics', query: 'Samsung Galaxy' }],
    }, { now, limit: 2 })
    expect(results[0].candidate.id).toBe('galaxy')
    expect(results[0].reasons).toContain('Matches a search you saved')
  })

  it('uses coarse locality labels instead of exposing exact distances', () => {
    const results = rankBuyerRecommendations([
      item('very-close', 'shop-a', 'other', 'Market basket', { distanceMeters: 850 }),
      item('farther', 'shop-b', 'other', 'Market basket', { distanceMeters: 18_000 }),
    ], {}, { now, limit: 2, personalization: false })
    expect(results[0].candidate.id).toBe('very-close')
    expect(results[0].reasons).toContain('Very close to your shared location')
    expect(results[0].reasons.join(' ')).not.toMatch(/\b(?:m|km)\b/)
  })

  it('gives underexposed and new shops a bounded opportunity without overriding relevance', () => {
    const results = rankBuyerRecommendations([
      item('new-relevant', 'shop-new', 'electronics', 'Samsung Galaxy phone', { sellerAgeDays: 10, sellerImpressions7d: 0 }),
      item('old-relevant', 'shop-old', 'electronics', 'Samsung Galaxy phone', { sellerAgeDays: 900, sellerImpressions7d: 500 }),
      item('new-irrelevant', 'shop-new2', 'farm-produce', 'Fresh cassava', { sellerAgeDays: 2, sellerImpressions7d: 0 }),
    ], {
      categoryInterests: [{ category: 'electronics', score: 30, lastSelectedAt: now }],
      savedProducts: [{ category: 'electronics', title: 'Samsung Galaxy phone' }],
    }, { now, limit: 3 })
    const newRelevant = results.find((entry) => entry.candidate.id === 'new-relevant')
    const oldRelevant = results.find((entry) => entry.candidate.id === 'old-relevant')
    const newIrrelevant = results.find((entry) => entry.candidate.id === 'new-irrelevant')
    expect(newRelevant.score).toBe(oldRelevant.score)
    expect(newRelevant.scoreBreakdown.exposureFairness).toBeLessThanOrEqual(7)
    expect(newRelevant.scoreBreakdown.exposureFairness).toBeGreaterThan(oldRelevant.scoreBreakdown.exposureFairness)
    expect(newRelevant.reasons).toContain('New')
    expect(newRelevant.reasons).not.toContain('A newer shop to discover')
    expect(newIrrelevant.score).toBeLessThan(newRelevant.score)
  })

  it('interleaves shops so one merchant cannot fill the opening rows', () => {
    const results = rankBuyerRecommendations([
      item('a1', 'shop-a', 'farm-produce', 'Fresh tomatoes'),
      item('a2', 'shop-a', 'farm-produce', 'Fresh onions'),
      item('a3', 'shop-a', 'farm-produce', 'Fresh cassava'),
      item('b1', 'shop-b', 'farm-produce', 'Fresh matooke'),
    ], {
      categoryInterests: [{ category: 'farm-produce', score: 20, lastSelectedAt: now }],
    }, { now, limit: 4, rotationBucket: 0 })
    expect(results).toHaveLength(4)
    expect(new Set(results.slice(0, 2).map((entry) => entry.candidate.userId)).size).toBe(2)
  })

  it('does not use any account preference when the buyer chooses general discovery', () => {
    const candidates = [
      item('electronics', 'shop-a', 'electronics', 'Samsung phone'),
      item('produce', 'shop-b', 'farm-produce', 'Fresh matooke'),
    ]
    const personalProfile = {
      categoryInterests: [{ category: 'electronics', score: 100, lastSelectedAt: now }],
      savedProducts: [{ category: 'electronics', title: 'Samsung Galaxy phone' }],
      followedShopIds: ['shop-a'],
    }
    const first = rankBuyerRecommendations(candidates, personalProfile, { now, personalization: false })
    const second = rankBuyerRecommendations(candidates, {}, { now, personalization: false })
    expect(first.map((entry) => entry.candidate.id)).toEqual(second.map((entry) => entry.candidate.id))
    expect(first.map((entry) => entry.score)).toEqual(second.map((entry) => entry.score))
  })

  it('meets the synthetic Ugandan buyer relevance benchmark at top five', () => {
    const profile = {
      categoryInterests: [{ category: 'farm-produce', score: 20, lastSelectedAt: now }],
      savedProducts: [{ category: 'farm-produce', title: 'Fresh matooke bunches' }],
      savedSearches: [{ query: 'dodo greens' }],
    }
    const catalog = [
      item('matooke-kalerwe', 'seller-a', 'farm-produce', 'Fresh matooke bunches', { area: 'Kalerwe', county: 'Kampala' }),
      item('dodo-wandegeya', 'seller-b', 'farm-produce', 'Fresh dodo greens', { area: 'Wandegeya', county: 'Kampala' }),
      item('tomatoes-ntinda', 'seller-c', 'farm-produce', 'Fresh tomatoes', { area: 'Ntinda', county: 'Kampala' }),
      item('amatooke-kamuli', 'seller-g', 'farm-produce', 'Amatooke bunches', { area: 'Kamuli', county: 'Kamuli' }),
      item('rice-jinja', 'seller-d', 'food-groceries', 'Rice 2kg pack', { area: 'Jinja', county: 'Jinja' }),
      item('shoes-kampala', 'seller-e', 'textiles-clothing', 'Leather shoes', { area: 'Kampala', county: 'Kampala' }),
      item('phone-kampala', 'seller-f', 'electronics', 'Samsung Galaxy smartphone', { area: 'Kampala', county: 'Kampala' }),
    ]
    const relevant = new Set(['matooke-kalerwe', 'dodo-wandegeya', 'tomatoes-ntinda', 'amatooke-kamuli', 'rice-jinja'])
    const results = rankBuyerRecommendations(catalog, profile, { now, limit: 5, rotationBucket: 20261230 })
    expect(precisionAtK(results, relevant, 5)).toBeGreaterThanOrEqual(0.8)
    expect(ndcgAtK(results, relevant, 5)).toBeGreaterThanOrEqual(0.9)
    expect(new Set(results.slice(0, 5).map((entry) => entry.candidate.userId)).size).toBeGreaterThanOrEqual(4)
  })

  it('returns no fake history-based explanation for anonymous buyers with no local signals', () => {
    const results = rankBuyerRecommendations([
      item('market-item', 'shop-a', 'other', 'Market basket'),
    ], {}, { now })
    expect(results[0].reasons).not.toContain('Similar to a product you saved')
    expect(results[0].reasons).not.toContain('From a shop you follow')
    expect(results[0].reasons).not.toContain('Related to a purchase you confirmed')
  })
})
