import type { IntakeSourceKind } from './contracts'

export const TELEGRAM_INTAKE_SESSION_VERSION = 1 as const
export const TELEGRAM_INTAKE_TTL_MS = 24 * 60 * 60 * 1000
export const TELEGRAM_INTAKE_MAX_EVIDENCE = 30
export const TELEGRAM_INTAKE_MAX_BYTES = 64 * 1024

export type TelegramIntakeEvidenceKind = 'text' | 'photo' | 'document' | 'voice' | 'location'

export interface TelegramIntakeEvidence {
  id: string
  messageId: number
  kind: TelegramIntakeEvidenceKind
  source: IntakeSourceKind
  receivedAt: string
  text?: string
  caption?: string
  fileId?: string
  fileUniqueId?: string
  mimeType?: string
  fileName?: string
  fileSize?: number
  latitude?: number
  longitude?: number
}

export interface TelegramIntakeSession {
  version: typeof TELEGRAM_INTAKE_SESSION_VERSION
  telegramUserHash: string
  ownerId: string
  status: 'collecting' | 'submitted'
  createdAt: string
  updatedAt: string
  expiresAt: string
  submittedAt?: string
  evidence: TelegramIntakeEvidence[]
}

export type TelegramIntakeAppendResult =
  | { ok: true; session: TelegramIntakeSession; added: boolean }
  | { ok: false; reason: 'expired' | 'full' | 'invalid' }

const encoder = new TextEncoder()

function serializedSize(value: unknown): number {
  const serialized = JSON.stringify(value)
  return typeof serialized === 'string' ? encoder.encode(serialized).byteLength : Number.POSITIVE_INFINITY
}

function validEvidence(item: TelegramIntakeEvidence): boolean {
  if (!item || typeof item !== 'object') return false
  if (typeof item.id !== 'string' || !/^[A-Za-z0-9:_-]{1,180}$/.test(item.id)) return false
  if (!Number.isSafeInteger(item.messageId) || item.messageId < 1) return false
  if (!['text', 'photo', 'document', 'voice', 'location'].includes(item.kind)) return false
  if (!['telegram_text', 'telegram_caption', 'telegram_photo', 'telegram_voice', 'telegram_document', 'telegram_location'].includes(item.source)) return false
  if (!Number.isFinite(Date.parse(item.receivedAt))) return false
  if (item.text !== undefined && (typeof item.text !== 'string' || item.text.length > 4000)) return false
  if (item.caption !== undefined && (typeof item.caption !== 'string' || item.caption.length > 1000)) return false
  if (item.fileId !== undefined && (typeof item.fileId !== 'string' || item.fileId.length > 512)) return false
  if (['photo', 'document', 'voice'].includes(item.kind) && (!item.fileId || !item.fileId.trim())) return false
  if (item.kind === 'text' && (typeof item.text !== 'string' || !item.text.trim())) return false
  if (item.fileUniqueId !== undefined && (typeof item.fileUniqueId !== 'string' || item.fileUniqueId.length > 128)) return false
  if (item.mimeType !== undefined && (typeof item.mimeType !== 'string' || item.mimeType.length > 160)) return false
  if (item.fileName !== undefined && (typeof item.fileName !== 'string' || item.fileName.length > 180)) return false
  if (item.fileSize !== undefined && (!Number.isSafeInteger(item.fileSize) || item.fileSize < 0 || item.fileSize > 20 * 1024 * 1024)) return false
  if (item.kind === 'location') {
    if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number' ||
      !Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) return false
    if (item.latitude < -90 || item.latitude > 90 || item.longitude < -180 || item.longitude > 180) return false
  }
  return true
}

export function createTelegramIntakeSession(input: {
  telegramUserHash: string
  ownerId: string
  now?: Date
}): TelegramIntakeSession {
  if (!/^[a-f0-9]{64}$/.test(input.telegramUserHash)) throw new Error('A hashed Telegram identity is required.')
  if (typeof input.ownerId !== 'string' || !input.ownerId.trim() || input.ownerId.length > 160) {
    throw new Error('A server-resolved Mudaala owner is required.')
  }
  const now = input.now ?? new Date()
  return {
    version: TELEGRAM_INTAKE_SESSION_VERSION,
    telegramUserHash: input.telegramUserHash,
    ownerId: input.ownerId,
    status: 'collecting',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + TELEGRAM_INTAKE_TTL_MS).toISOString(),
    evidence: [],
  }
}

export function parseTelegramIntakeSession(value: string): TelegramIntakeSession | null {
  try {
    const parsed = JSON.parse(value) as TelegramIntakeSession
    if (!parsed || parsed.version !== TELEGRAM_INTAKE_SESSION_VERSION) return null
    if (!/^[a-f0-9]{64}$/.test(parsed.telegramUserHash) || typeof parsed.ownerId !== 'string' || !parsed.ownerId.trim() || parsed.ownerId.length > 160) return null
    if (!['collecting', 'submitted'].includes(parsed.status)) return null
    if (![parsed.createdAt, parsed.updatedAt, parsed.expiresAt].every((item) => typeof item === 'string' && Number.isFinite(Date.parse(item)))) return null
    if (parsed.status === 'submitted' && (typeof parsed.submittedAt !== 'string' || !Number.isFinite(Date.parse(parsed.submittedAt)))) return null
    if (parsed.status === 'collecting' && parsed.submittedAt !== undefined) return null
    if (Date.parse(parsed.expiresAt) - Date.parse(parsed.updatedAt) !== TELEGRAM_INTAKE_TTL_MS) return null
    if (parsed.submittedAt !== undefined && (Date.parse(parsed.submittedAt) < Date.parse(parsed.updatedAt) || Date.parse(parsed.submittedAt) > Date.parse(parsed.expiresAt))) return null
    if (!Array.isArray(parsed.evidence) || parsed.evidence.length > TELEGRAM_INTAKE_MAX_EVIDENCE || parsed.evidence.some((item) => !validEvidence(item))) return null
    if (new Set(parsed.evidence.map((item) => item.id)).size !== parsed.evidence.length) return null
    if (serializedSize(parsed) > TELEGRAM_INTAKE_MAX_BYTES) return null
    return parsed
  } catch {
    return null
  }
}

export function appendTelegramIntakeEvidence(
  session: TelegramIntakeSession,
  evidence: TelegramIntakeEvidence,
  now = new Date(),
): TelegramIntakeAppendResult {
  if (session.version !== TELEGRAM_INTAKE_SESSION_VERSION || !validEvidence(evidence)) return { ok: false, reason: 'invalid' }
  if (session.status !== 'collecting' || Date.parse(session.expiresAt) <= now.getTime()) return { ok: false, reason: 'expired' }
  const existing = session.evidence.find((item) => item.id === evidence.id)
  if (existing) {
    return JSON.stringify(existing) === JSON.stringify(evidence)
      ? { ok: true, session, added: false }
      : { ok: false, reason: 'invalid' }
  }
  if (session.evidence.length >= TELEGRAM_INTAKE_MAX_EVIDENCE) return { ok: false, reason: 'full' }
  const next: TelegramIntakeSession = {
    ...session,
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + TELEGRAM_INTAKE_TTL_MS).toISOString(),
    evidence: [...session.evidence, evidence],
  }
  if (serializedSize(next) > TELEGRAM_INTAKE_MAX_BYTES) return { ok: false, reason: 'full' }
  return { ok: true, session: next, added: true }
}

export function submitTelegramIntakeSession(session: TelegramIntakeSession, now = new Date()): TelegramIntakeSession {
  if (session.status !== 'collecting' || Date.parse(session.expiresAt) <= now.getTime()) {
    throw new Error('This merchant intake session has expired or is already closed.')
  }
  if (!session.evidence.length) throw new Error('Add at least one message or file before submitting intake.')
  return { ...session, status: 'submitted', submittedAt: now.toISOString() }
}

export function telegramIntakeSummary(session: TelegramIntakeSession): {
  total: number
  text: number
  photos: number
  documents: number
  voiceNotes: number
  locations: number
} {
  return {
    total: session.evidence.length,
    text: session.evidence.filter((item) => item.kind === 'text').length,
    photos: session.evidence.filter((item) => item.kind === 'photo').length,
    documents: session.evidence.filter((item) => item.kind === 'document').length,
    voiceNotes: session.evidence.filter((item) => item.kind === 'voice').length,
    locations: session.evidence.filter((item) => item.kind === 'location').length,
  }
}
