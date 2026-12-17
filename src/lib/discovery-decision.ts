import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

/** Keep anonymous decision evidence for the same 90-day window as exposure telemetry. */
export const DISCOVERY_DECISION_RETENTION_DAYS = 90

export type DiscoveryDecisionContextInput = {
  page: number; pageSize: number; sort: string
  type?: string | null; category?: string | null; county?: string | null; unit?: string | null
  minPrice?: number | null; maxPrice?: number | null
  hasTextQuery: boolean; searchTermGroupCount: number
  hasNearbySort: boolean; usesAreaAffinity: boolean; usesCountyAffinity: boolean
}

/** Strict allowlist: raw query, exact coordinates and buyer/device identifiers are not accepted. */
export function buildDiscoveryDecisionContext(input: DiscoveryDecisionContextInput) {
  return {
    page: Math.max(1, Math.trunc(input.page)),
    pageSize: Math.max(1, Math.min(100, Math.trunc(input.pageSize))),
    sort: input.sort,
    filters: { type: input.type ?? null, category: input.category ?? null, county: input.county ?? null, unit: input.unit ?? null, minPrice: input.minPrice ?? null, maxPrice: input.maxPrice ?? null },
    search: { present: input.hasTextQuery, termGroupCount: Math.max(0, Math.trunc(input.searchTermGroupCount)) },
    locationSignals: { nearbySort: input.hasNearbySort, areaAffinityUsed: input.usesAreaAffinity, countyAffinityUsed: input.usesCountyAffinity },
  }
}

export type DiscoveryCandidateSnapshotInput = {
  listingId: string; rank: number; score?: number; reasons?: string[]
  scoreBreakdown?: Record<string, number>; preDiversityRank?: number; relevanceScore?: number
  freshnessBand?: number; hasPhoto?: boolean; located?: boolean; selectionReason?: string
}

export function buildDiscoveryCandidateSnapshot(entries: readonly DiscoveryCandidateSnapshotInput[]) {
  return entries.slice(0, 500).map((entry) => ({
    listingId: entry.listingId, rank: entry.rank,
    ...(entry.score !== undefined ? { score: entry.score } : {}),
    ...(entry.reasons ? { reasons: entry.reasons.slice(0, 8) } : {}),
    ...(entry.scoreBreakdown ? { scoreBreakdown: entry.scoreBreakdown } : {}),
    ...(entry.preDiversityRank !== undefined ? { preDiversityRank: entry.preDiversityRank } : {}),
    ...(entry.relevanceScore !== undefined ? { relevanceScore: entry.relevanceScore } : {}),
    ...(entry.freshnessBand !== undefined ? { freshnessBand: entry.freshnessBand } : {}),
    ...(entry.hasPhoto !== undefined ? { hasPhoto: entry.hasPhoto } : {}),
    ...(entry.located !== undefined ? { located: entry.located } : {}),
    ...(entry.selectionReason ? { selectionReason: entry.selectionReason } : {}),
  }))
}

export async function recordDiscoveryDecision(input: {
  strategy: string; policyVersion: string
  context: ReturnType<typeof buildDiscoveryDecisionContext>
  candidateSnapshot: ReturnType<typeof buildDiscoveryCandidateSnapshot>
  candidateCount: number; matchedCount: number; selectedListingIds: string[]; page: number; pageSize: number
}): Promise<string | null> {
  try {
    const created = await db.discoveryDecision.create({
      data: {
        surface: 'BROWSE', strategy: input.strategy, policyVersion: input.policyVersion,
        context: input.context as Prisma.InputJsonValue,
        candidateSnapshot: input.candidateSnapshot as Prisma.InputJsonValue,
        selectedListingIds: input.selectedListingIds as unknown as Prisma.InputJsonValue,
        candidateCount: Math.max(0, input.candidateCount), matchedCount: Math.max(0, input.matchedCount),
        selectedCount: input.selectedListingIds.length, page: input.page, pageSize: input.pageSize,
      }, select: { id: true },
    })
    return created.id
  } catch {
    console.error('[discovery-decision] decision snapshot could not be recorded')
    return null
  }
}

export async function recordDiscoveryDecisionExposures(input: Array<{ decisionId: string; listingId: string; surface: string; posBucket: number; kind: string }>): Promise<number> {
  if (input.length === 0) return 0
  try {
    const result = await db.discoveryDecisionExposure.createMany({ data: input, skipDuplicates: true })
    return result.count
  } catch {
    console.error('[discovery-decision] exposure links could not be recorded')
    return 0
  }
}
