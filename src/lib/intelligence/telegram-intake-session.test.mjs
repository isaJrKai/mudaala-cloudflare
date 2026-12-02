import { describe, expect, test } from 'bun:test'
import {
  TELEGRAM_INTAKE_MAX_EVIDENCE,
  appendTelegramIntakeEvidence,
  createTelegramIntakeSession,
  parseTelegramIntakeSession,
  submitTelegramIntakeSession,
  telegramIntakeSummary,
} from './telegram-intake-session'

const now = new Date('2026-12-02T12:00:00.000Z')
const identity = 'a'.repeat(64)
const textEvidence = (id, text) => ({
  id, messageId: Number(id.replace(/\D/g, '')) || 1, kind: 'text', source: 'telegram_text', receivedAt: now.toISOString(), text,
})

describe('bounded Telegram merchant intake sessions', () => {
  test('creates an owner-bound session with a rolling 24-hour expiry', () => {
    const session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    expect(session.ownerId).toBe('merchant-1')
    expect(session.status).toBe('collecting')
    expect(Date.parse(session.expiresAt) - now.getTime()).toBe(24 * 60 * 60 * 1000)
  })

  test('accepts mixed text, captioned photo, document, voice and location evidence', () => {
    let session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    const evidence = [
      textEvidence('m1:text', 'My shop is in Ntinda, Kampala'),
      { id: 'm2:photo', messageId: 2, kind: 'photo', source: 'telegram_caption', receivedAt: now.toISOString(), fileId: 'telegram-file-photo', caption: 'Black Nike shoes UGX 120,000' },
      { id: 'm3:document', messageId: 3, kind: 'document', source: 'telegram_document', receivedAt: now.toISOString(), fileId: 'telegram-file-doc', fileName: 'stock-list.pdf', mimeType: 'application/pdf' },
      { id: 'm4:voice', messageId: 4, kind: 'voice', source: 'telegram_voice', receivedAt: now.toISOString(), fileId: 'telegram-file-voice', mimeType: 'audio/ogg' },
      { id: 'm5:location', messageId: 5, kind: 'location', source: 'telegram_location', receivedAt: now.toISOString(), latitude: 0.3476, longitude: 32.5825 },
    ]
    for (const item of evidence) {
      const result = appendTelegramIntakeEvidence(session, item, now)
      expect(result.ok).toBe(true)
      if (result.ok) session = result.session
    }
    expect(telegramIntakeSummary(session)).toEqual({ total: 5, text: 1, photos: 1, documents: 1, voiceNotes: 1, locations: 1 })
    expect(parseTelegramIntakeSession(JSON.stringify(session))?.evidence).toHaveLength(5)
  })

  test('deduplicates the same Telegram message after webhook retries', () => {
    const session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    const evidence = textEvidence('message-42:text', 'Shop in Kikuubo')
    const first = appendTelegramIntakeEvidence(session, evidence, now)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const retry = appendTelegramIntakeEvidence(first.session, evidence, now)
    expect(retry).toEqual({ ok: true, session: first.session, added: false })
    expect(appendTelegramIntakeEvidence(first.session, { ...evidence, text: 'edited content' }, now)).toEqual({ ok: false, reason: 'invalid' })
  })

  test('extends expiry only when new evidence is accepted', () => {
    const session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    const later = new Date(now.getTime() + 60 * 60 * 1000)
    const added = appendTelegramIntakeEvidence(session, textEvidence('message-2:text', 'Shoes and bags'), later)
    expect(added.ok && Date.parse(added.session.expiresAt)).toBe(later.getTime() + 24 * 60 * 60 * 1000)
  })

  test('rejects expired sessions, malformed media and invalid coordinates', () => {
    const session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    const expired = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    expect(appendTelegramIntakeEvidence(session, textEvidence('m1:text', 'Too late'), expired)).toEqual({ ok: false, reason: 'expired' })
    expect(appendTelegramIntakeEvidence(session, { id: 'm2:photo', messageId: 2, kind: 'photo', source: 'telegram_photo', receivedAt: now.toISOString() }, now)).toEqual({ ok: false, reason: 'invalid' })
    expect(appendTelegramIntakeEvidence(session, { id: 'm3:location', messageId: 3, kind: 'location', source: 'telegram_location', receivedAt: now.toISOString(), latitude: 120, longitude: 32 }, now)).toEqual({ ok: false, reason: 'invalid' })
  })

  test('enforces evidence count and serialized byte limits', () => {
    let session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    for (let index = 1; index <= TELEGRAM_INTAKE_MAX_EVIDENCE; index++) {
      const result = appendTelegramIntakeEvidence(session, textEvidence('m' + index + ':text', 'item ' + index), now)
      expect(result.ok).toBe(true)
      if (result.ok) session = result.session
    }
    expect(appendTelegramIntakeEvidence(session, textEvidence('m99:text', 'one more'), now)).toEqual({ ok: false, reason: 'full' })
    expect(appendTelegramIntakeEvidence(createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now }), textEvidence('m1:text', 'x'.repeat(4000)), now).ok).toBe(true)
    let byteBounded = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    for (let index = 1; index <= 4; index++) {
      const result = appendTelegramIntakeEvidence(byteBounded, textEvidence('large-' + index + ':text', 'x'.repeat(3500)), now)
      expect(result.ok).toBe(true)
      if (result.ok) byteBounded = result.session
    }
    expect(appendTelegramIntakeEvidence(byteBounded, textEvidence('large-5:text', 'x'.repeat(3500)), now)).toEqual({ ok: false, reason: 'full' })
  })

  test('submission is explicit and preserves evidence without publishing it', () => {
    const session = createTelegramIntakeSession({ telegramUserHash: identity, ownerId: 'merchant-1', now })
    const added = appendTelegramIntakeEvidence(session, textEvidence('m1:text', 'We sell shoes'), now)
    expect(added.ok).toBe(true)
    if (!added.ok) return
    const submitted = submitTelegramIntakeSession(added.session, now)
    expect(submitted.status).toBe('submitted')
    expect(submitted.evidence).toEqual(added.session.evidence)
    expect(() => submitTelegramIntakeSession(session, now)).toThrow()
  })

  test('rejects corrupted persisted state and ownerless sessions', () => {
    expect(parseTelegramIntakeSession('{broken')).toBeNull()
    expect(() => createTelegramIntakeSession({ telegramUserHash: identity, ownerId: ' ', now })).toThrow()
    expect(() => createTelegramIntakeSession({ telegramUserHash: '123', ownerId: 'merchant-1', now })).toThrow()
  })
})
