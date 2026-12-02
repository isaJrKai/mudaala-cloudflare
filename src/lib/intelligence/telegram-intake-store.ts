import { createHmac } from 'node:crypto'
import { db } from '@/lib/db'
import { decryptTelegramIntakeValue, encryptTelegramIntakeValue } from './telegram-intake-crypto'
import {
  appendTelegramIntakeEvidence,
  createTelegramIntakeSession,
  parseTelegramIntakeSession,
  submitTelegramIntakeSession,
  type TelegramIntakeEvidence,
  type TelegramIntakeSession,
} from './telegram-intake-session'

function telegramIntakeHmac(telegramUserId: number, purpose: string): string {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) throw new Error('A valid Telegram identity is required.')
  const key = process.env.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENC_KEY
  if (!key) throw new Error('Settings encryption key is required to protect Telegram intake identity')
  return createHmac('sha256', key).update('mudaala:telegram-intake:' + purpose + ':v1:', 'utf8').update(String(telegramUserId), 'utf8').digest('hex')
}

function parseStoredTelegramIntakeSession(value: string): TelegramIntakeSession | null {
  try {
    return parseTelegramIntakeSession(decryptTelegramIntakeValue(value))
  } catch {
    return null
  }
}

export function telegramIntakeSessionKey(telegramUserId: number): string {
  return 'telegram:intake:v1:' + telegramIntakeHmac(telegramUserId, 'session-key')
}

export function telegramIntakeIdentityHash(telegramUserId: number): string {
  return telegramIntakeHmac(telegramUserId, 'identity')
}

export async function getTelegramIntakeSession(
  telegramUserId: number,
  ownerId: string,
): Promise<TelegramIntakeSession | null> {
  const key = telegramIntakeSessionKey(telegramUserId)
  const record = await db.appSetting.findUnique({ where: { key } })
  if (!record) return null
  const session = parseStoredTelegramIntakeSession(record.value)
  if (!session || session.telegramUserHash !== telegramIntakeIdentityHash(telegramUserId) ||
    session.ownerId !== ownerId || Date.parse(session.expiresAt) <= Date.now()) {
    await db.appSetting.deleteMany({ where: { key, value: record.value } })
    return null
  }
  return session
}

export async function startTelegramIntakeSession(
  telegramUserId: number,
  ownerId: string,
): Promise<{ session: TelegramIntakeSession; resumed: boolean }> {
  const key = telegramIntakeSessionKey(telegramUserId)
  const existing = await db.appSetting.findUnique({ where: { key } })
  if (existing) {
    const parsed = parseStoredTelegramIntakeSession(existing.value)
    if (parsed && parsed.telegramUserHash === telegramIntakeIdentityHash(telegramUserId) &&
      parsed.ownerId === ownerId && Date.parse(parsed.expiresAt) > Date.now()) {
      return { session: parsed, resumed: true }
    }
    await db.appSetting.deleteMany({ where: { key, value: existing.value } })
  }
  const session = createTelegramIntakeSession({
    telegramUserHash: telegramIntakeIdentityHash(telegramUserId),
    ownerId,
  })
  try {
    await db.appSetting.create({ data: { key, value: encryptTelegramIntakeValue(JSON.stringify(session)) } })
    return { session, resumed: false }
  } catch (error) {
    if ((error as { code?: string })?.code !== 'P2002') throw error
    const winner = await db.appSetting.findUnique({ where: { key } })
    const parsed = winner ? parseStoredTelegramIntakeSession(winner.value) : null
    if (parsed && parsed.telegramUserHash === telegramIntakeIdentityHash(telegramUserId) &&
      parsed.ownerId === ownerId && Date.parse(parsed.expiresAt) > Date.now()) {
      return { session: parsed, resumed: true }
    }
    throw new Error('A concurrent merchant intake session could not be safely resumed.')
  }
}

/** Compare-and-swap writes prevent concurrent webhook updates losing evidence. */
export async function appendTelegramIntakeSessionEvidence(input: {
  telegramUserId: number
  ownerId: string
  evidence: TelegramIntakeEvidence
}): Promise<{ session: TelegramIntakeSession; added: boolean } | null> {
  const key = telegramIntakeSessionKey(input.telegramUserId)
  for (let attempt = 0; attempt < 3; attempt++) {
    const record = await db.appSetting.findUnique({ where: { key } })
    if (!record) return null
    const session = parseStoredTelegramIntakeSession(record.value)
    if (!session || session.ownerId !== input.ownerId ||
      session.telegramUserHash !== telegramIntakeIdentityHash(input.telegramUserId) ||
      Date.parse(session.expiresAt) <= Date.now()) {
      await db.appSetting.deleteMany({ where: { key, value: record.value } })
      return null
    }
    if (session.status !== 'collecting') return null
    const next = appendTelegramIntakeEvidence(session, input.evidence)
    if (!next.ok) throw new Error(next.reason === 'full'
      ? 'This intake has reached its safe storage limit. Submit it or start a new intake.'
      : 'This intake message could not be safely stored.')
    if (!next.added) return { session, added: false }
    const updated = await db.appSetting.updateMany({
      where: { key, value: record.value },
      data: { value: encryptTelegramIntakeValue(JSON.stringify(next.session)) },
    })
    if (updated.count === 1) return { session: next.session, added: true }
  }
  throw new Error('The intake changed while saving. Please send that item again.')
}

export async function submitTelegramIntakeSessionForReview(
  telegramUserId: number,
  ownerId: string,
): Promise<TelegramIntakeSession | null> {
  const key = telegramIntakeSessionKey(telegramUserId)
  for (let attempt = 0; attempt < 3; attempt++) {
    const record = await db.appSetting.findUnique({ where: { key } })
    if (!record) return null
    const session = parseStoredTelegramIntakeSession(record.value)
    if (!session || session.ownerId !== ownerId ||
      session.telegramUserHash !== telegramIntakeIdentityHash(telegramUserId) ||
      Date.parse(session.expiresAt) <= Date.now()) {
      await db.appSetting.deleteMany({ where: { key, value: record.value } })
      return null
    }
    if (session.status === 'submitted') return session
    if (!session.evidence.length) return null
    const next = submitTelegramIntakeSession(session)
    const updated = await db.appSetting.updateMany({
      where: { key, value: record.value },
      data: { value: encryptTelegramIntakeValue(JSON.stringify(next)), updatedAt: new Date(session.updatedAt) },
    })
    if (updated.count === 1) return next
  }
  throw new Error('The intake changed while submitting. Please try again.')
}

export async function cancelTelegramIntakeSession(telegramUserId: number): Promise<boolean> {
  const key = telegramIntakeSessionKey(telegramUserId)
  const result = await db.appSetting.deleteMany({ where: { key } })
  return result.count === 1
}


/**
 * Bounded scheduled cleanup. The AppSetting updatedAt value tracks the last
 * accepted evidence (including after submit), so expired payloads are deleted
 * even when a merchant never returns to the bot.
 */
export async function cleanupExpiredTelegramIntakeSessions(limit = 100): Promise<number> {
  const boundedLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(limit, 500)) : 100
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const stale = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:intake:v1:' }, updatedAt: { lt: cutoff } },
    select: { key: true },
    orderBy: { updatedAt: 'asc' },
    take: boundedLimit,
  })
  if (!stale.length) return 0
  const deleted = await db.appSetting.deleteMany({
    where: { key: { in: stale.map((item) => item.key) }, updatedAt: { lt: cutoff } },
  })
  return deleted.count
}
