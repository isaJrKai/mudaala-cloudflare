/**
 * Stable, provider-neutral contracts for Mudaala intelligence tasks.
 *
 * These types deliberately contain proposals and evidence references only.
 * They do not grant access to Mudaala records or authorise domain writes.
 */

export const INTELLIGENCE_CONTRACT_VERSION = 1 as const

export type IntelligenceTask =
  | 'merchant-intake.extract'
  | 'merchant-intake.classify'
  | 'merchant-intake.match-media'

export type IntelligenceChannel = 'telegram' | 'web' | 'whatsapp' | 'internal'

export type IntakeSourceKind =
  | 'telegram_text'
  | 'telegram_caption'
  | 'telegram_photo'
  | 'telegram_voice'
  | 'telegram_document'
  | 'telegram_location'
  | 'web_text'
  | 'web_photo'
  | 'web_document'
  | 'human_correction'

export type IntakeExtractionMethod = 'deterministic' | 'model' | 'human'

export type IntakeFactValue = string | number | boolean | null

/**
 * A fact is a claim extracted from merchant-supplied material, not verified
 * commerce truth. field is a stable path such as shop.area or products.p1.price.
 */
export interface MerchantIntakeFact {
  id: string
  field: string
  value: IntakeFactValue
  source: IntakeSourceKind
  evidenceId?: string
  confidence?: number
  extraction: IntakeExtractionMethod
  observedAt: string
}

export interface MerchantIntakeConflict {
  field: string
  factIds: string[]
}

export type MerchantIntakeStatus = 'collecting' | 'needs_review' | 'ready_for_owner_review'

export interface MerchantIntakeDraft {
  contractVersion: typeof INTELLIGENCE_CONTRACT_VERSION
  ownerId: string
  channel: IntelligenceChannel
  status: MerchantIntakeStatus
  facts: MerchantIntakeFact[]
  conflicts: MerchantIntakeConflict[]
  createdAt: string
  updatedAt: string
}

export interface IntelligenceUsage {
  inputTokens?: number
  outputTokens?: number
  estimatedCostMicros?: number
}

export interface IntelligenceTaskReceipt {
  task: IntelligenceTask
  contractVersion: typeof INTELLIGENCE_CONTRACT_VERSION
  provider: string
  completedAt: string
  usage?: IntelligenceUsage
}

/** A proposed action is inert until a domain service authorises and executes it. */
export interface ProposedIntelligenceAction {
  kind: string
  payload: Record<string, unknown>
  requiresOwnerApproval: true
  evidenceIds: string[]
}
