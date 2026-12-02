import { describe, expect, test } from 'bun:test'
import { telegramIntakeEvidenceFromMessage } from './telegram-intake-message'

const receivedAt = new Date('2026-12-02T12:00:00.000Z')

describe('Telegram merchant intake message adapter', () => {
  test('normalizes text and trims merchant input', () => {
    expect(telegramIntakeEvidenceFromMessage({ message_id: 1, text: '  Shop in Kikuubo  ' }, receivedAt)).toEqual({
      id: '1:text', messageId: 1, kind: 'text', source: 'telegram_text',
      receivedAt: receivedAt.toISOString(), text: 'Shop in Kikuubo',
    })
  })

  test('uses Telegram message dates so webhook retries produce identical evidence', () => {
    const message = { message_id: 11, date: Math.floor(receivedAt.getTime() / 1000), text: 'My shop is in Ntinda' }
    const first = telegramIntakeEvidenceFromMessage(message, receivedAt)
    const retriedLater = telegramIntakeEvidenceFromMessage(message, new Date(receivedAt.getTime() + 60_000))
    expect(retriedLater).toEqual(first)
    expect(first.receivedAt).toBe(new Date(message.date * 1000).toISOString())
  })

  test('keeps the largest photo reference and its caption provenance', () => {
    const result = telegramIntakeEvidenceFromMessage({
      message_id: 2,
      caption: '  Black Nike shoes UGX 120,000 ',
      photo: [
        { file_id: 'small-photo', file_unique_id: 'small', width: 90, height: 90 },
        { file_id: 'large-photo', file_unique_id: 'large', width: 900, height: 900 },
      ],
    }, receivedAt)
    expect(result).toMatchObject({
      id: '2:photo', kind: 'photo', source: 'telegram_caption',
      fileId: 'large-photo', fileUniqueId: 'large', caption: 'Black Nike shoes UGX 120,000',
    })
  })

  test('normalizes document and voice references without downloading them', () => {
    expect(telegramIntakeEvidenceFromMessage({
      message_id: 3,
      caption: 'Stock list',
      document: { file_id: 'pdf-id', file_unique_id: 'pdf-unique', file_name: 'stock.pdf', mime_type: 'application/pdf', file_size: 2048 },
    }, receivedAt)).toMatchObject({
      id: '3:document', kind: 'document', source: 'telegram_caption', fileId: 'pdf-id',
      fileName: 'stock.pdf', mimeType: 'application/pdf', fileSize: 2048,
    })
    expect(telegramIntakeEvidenceFromMessage({
      message_id: 4,
      voice: { file_id: 'voice-id', file_unique_id: 'voice-unique', mime_type: 'audio/ogg', file_size: 4096 },
    }, receivedAt)).toMatchObject({
      id: '4:voice', kind: 'voice', source: 'telegram_voice', fileId: 'voice-id', mimeType: 'audio/ogg',
    })
  })

  test('validates location pins and preserves coordinates', () => {
    expect(telegramIntakeEvidenceFromMessage({
      message_id: 5, location: { latitude: 0.3476, longitude: 32.5825 },
    }, receivedAt)).toMatchObject({
      id: '5:location', kind: 'location', source: 'telegram_location', latitude: 0.3476, longitude: 32.5825,
    })
    expect(telegramIntakeEvidenceFromMessage({
      message_id: 6, location: { latitude: 120, longitude: 32 },
    }, receivedAt)).toBeNull()
  })

  test('rejects missing message IDs, empty messages and truncated file references', () => {
    expect(telegramIntakeEvidenceFromMessage({ text: 'No message ID' }, receivedAt)).toBeNull()
    expect(telegramIntakeEvidenceFromMessage({ message_id: 7 }, receivedAt)).toBeNull()
    expect(telegramIntakeEvidenceFromMessage({ message_id: 8, photo: [{ file_id: 'x'.repeat(513) }] }, receivedAt)).toBeNull()
  })
})
