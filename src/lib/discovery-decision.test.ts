// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { buildDiscoveryCandidateSnapshot, buildDiscoveryDecisionContext } from './discovery-decision'

describe('discovery decision evidence', () => {
  it('records coarse filter intent but never raw query text or buyer coordinates', () => {
    const context = buildDiscoveryDecisionContext({ page: 1, pageSize: 20, sort: 'discovery', category: 'farm-produce', county: 'Kampala', hasTextQuery: true, searchTermGroupCount: 2, hasNearbySort: false, usesAreaAffinity: true, usesCountyAffinity: true })
    const serialized = JSON.stringify(context)
    expect(serialized).toContain('farm-produce')
    expect(serialized).toContain('Kampala')
    expect(serialized).not.toContain('fresh matooke near my home')
    expect(serialized).not.toContain('0.3136')
    expect(serialized).not.toContain('32.5811')
  })
  it('bounds candidate snapshots and stores only allowlisted ranking evidence', () => {
    const rows = Array.from({ length: 510 }, (_, index) => ({ listingId: 'listing-' + index, rank: index + 1, score: 42.5, reasons: ['In your selected category'], scoreBreakdown: { relevance: 32, freshness: 8.5 }, title: 'must not be persisted', userId: 'must-not-be-persisted', rawSearchText: 'private buyer phrase' }))
    const snapshot = buildDiscoveryCandidateSnapshot(rows)
    expect(snapshot).toHaveLength(500)
    expect(snapshot[0]).toEqual({ listingId: 'listing-0', rank: 1, score: 42.5, reasons: ['In your selected category'], scoreBreakdown: { relevance: 32, freshness: 8.5 } })
    expect(JSON.stringify(snapshot)).not.toContain('must not be persisted')
    expect(JSON.stringify(snapshot)).not.toContain('private buyer phrase')
  })
  it('clamps page metadata', () => {
    const context = buildDiscoveryDecisionContext({ page: 0, pageSize: 500, sort: 'newest', hasTextQuery: false, searchTermGroupCount: 0, hasNearbySort: false, usesAreaAffinity: false, usesCountyAffinity: false })
    expect(context.page).toBe(1)
    expect(context.pageSize).toBe(100)
  })
})
