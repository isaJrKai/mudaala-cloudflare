import {
  INTELLIGENCE_CONTRACT_VERSION,
  type IntelligenceChannel,
  type IntakeFactValue,
  type MerchantIntakeConflict,
  type MerchantIntakeDraft,
  type MerchantIntakeFact,
} from './contracts'

const MAX_FACTS = 250
const MAX_FACT_ID_LENGTH = 100
const MAX_TEXT_VALUE_LENGTH = 4000

function validFact(fact: MerchantIntakeFact): boolean {
  if (!fact || typeof fact !== 'object') return false
  if (typeof fact.id !== 'string' || !fact.id.trim() || fact.id.length > MAX_FACT_ID_LENGTH) return false
  if (typeof fact.field !== 'string' || !/^[a-zA-Z0-9_.:[\]-]{1,160}$/.test(fact.field)) return false
  if (fact.value !== null && !['string', 'number', 'boolean'].includes(typeof fact.value)) return false
  if (typeof fact.value === 'string' && fact.value.length > MAX_TEXT_VALUE_LENGTH) return false
  if (typeof fact.value === 'number' && !Number.isFinite(fact.value)) return false
  if (!['telegram_text', 'telegram_caption', 'telegram_photo', 'telegram_voice', 'telegram_document', 'telegram_location', 'web_text', 'web_photo', 'web_document', 'human_correction'].includes(fact.source)) return false
  if (!['deterministic', 'model', 'human'].includes(fact.extraction)) return false
  if (fact.confidence !== undefined && (!Number.isFinite(fact.confidence) || fact.confidence < 0 || fact.confidence > 1)) return false
  if (!Number.isFinite(Date.parse(fact.observedAt))) return false
  return fact.evidenceId === undefined || (typeof fact.evidenceId === 'string' && fact.evidenceId.length <= 160)
}

export function createMerchantIntakeDraft(input: {
  ownerId: string
  channel: IntelligenceChannel
  now?: Date
}): MerchantIntakeDraft {
  if (!input.ownerId.trim() || input.ownerId.length > 160) throw new Error('A valid server-resolved owner is required.')
  if (!['telegram', 'web', 'whatsapp', 'internal'].includes(input.channel)) throw new Error('An accepted intake channel is required.')
  const now = (input.now ?? new Date()).toISOString()
  return {
    contractVersion: INTELLIGENCE_CONTRACT_VERSION,
    ownerId: input.ownerId,
    channel: input.channel,
    status: 'collecting',
    facts: [],
    conflicts: [],
    createdAt: now,
    updatedAt: now,
  }
}

function sameValue(left: IntakeFactValue, right: IntakeFactValue): boolean {
  return Object.is(left, right)
}

/**
 * Adds evidence without silently replacing earlier merchant claims.
 * Conflicting values remain visible for owner review; model confidence never
 * breaks a tie or changes ownership, price or publication state.
 */
export function mergeMerchantIntakeFacts(
  draft: MerchantIntakeDraft,
  incoming: readonly MerchantIntakeFact[],
  now = new Date(),
): MerchantIntakeDraft {
  if (draft.contractVersion !== INTELLIGENCE_CONTRACT_VERSION) throw new Error('Unsupported merchant-intake contract version.')
  if (incoming.length > MAX_FACTS || draft.facts.length + incoming.length > MAX_FACTS) {
    throw new Error('The merchant-intake fact limit has been reached.')
  }
  if (draft.facts.some((fact) => !validFact(fact)) || incoming.some((fact) => !validFact(fact))) {
    throw new Error('One or more intake facts are invalid.')
  }

  const facts = [...draft.facts]
  const knownById = new Map(facts.map((fact) => [fact.id, fact]))
  for (const fact of incoming) {
    const existing = knownById.get(fact.id)
    if (existing) {
      if (existing.field !== fact.field || !sameValue(existing.value, fact.value) || existing.source !== fact.source) {
        throw new Error('An intake evidence ID cannot be reused for different content.')
      }
      continue
    }
    facts.push({ ...fact })
    knownById.set(fact.id, fact)
  }

  const byField = new Map<string, MerchantIntakeFact[]>()
  for (const fact of facts) {
    const group = byField.get(fact.field) ?? []
    group.push(fact)
    byField.set(fact.field, group)
  }
  const conflicts: MerchantIntakeConflict[] = []
  for (const [field, group] of byField) {
    const distinct = group.filter((fact, index) =>
      group.findIndex((candidate) => sameValue(candidate.value, fact.value)) === index,
    )
    if (distinct.length > 1) conflicts.push({ field, factIds: group.map((fact) => fact.id) })
  }

  return {
    ...draft,
    facts,
    conflicts,
    status: conflicts.length ? 'needs_review' : 'collecting',
    updatedAt: now.toISOString(),
  }
}

export function merchantIntakeFieldValues(draft: MerchantIntakeDraft, field: string): IntakeFactValue[] {
  const values: IntakeFactValue[] = []
  for (const fact of draft.facts) {
    if (fact.field === field && !values.some((value) => sameValue(value, fact.value))) values.push(fact.value)
  }
  return values
}

/** Explicit owner review is a separate state transition from extraction. */
export function markMerchantIntakeReadyForOwnerReview(
  draft: MerchantIntakeDraft,
  now = new Date(),
): MerchantIntakeDraft {
  if (draft.conflicts.length) throw new Error('Resolve intake conflicts before requesting owner review.')
  return { ...draft, status: 'ready_for_owner_review', updatedAt: now.toISOString() }
}
