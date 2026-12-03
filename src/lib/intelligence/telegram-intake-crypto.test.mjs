import { describe, expect, test } from 'bun:test'
import { decryptTelegramIntakeValue, encryptTelegramIntakeValue } from './telegram-intake-crypto'

describe('encrypted Telegram merchant intake storage', () => {
  test('encrypts payloads with authenticated encryption and rejects tampering or wrong keys', () => {
    const original = process.env.SETTINGS_ENCRYPTION_KEY
    const originalAlias = process.env.SETTINGS_ENC_KEY
    try {
      delete process.env.SETTINGS_ENC_KEY
      process.env.SETTINGS_ENCRYPTION_KEY = 'test-only-telegram-intake-key'
      const plaintext = JSON.stringify({ shop: 'Kaiso Electronics', location: 'Kikuubo', coordinates: [0.3, 32.5] })
      const encrypted = encryptTelegramIntakeValue(plaintext)
      expect(encrypted.startsWith('enc:telegram-intake:v1:')).toBe(true)
      expect(encrypted).not.toContain('Kaiso Electronics')
      expect(decryptTelegramIntakeValue(encrypted)).toBe(plaintext)

      const changedTag = encrypted.replace(/:([^:]+):([^:]+)$/, (_match, tag, data) => ':' + (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1) + ':' + data)
      expect(() => decryptTelegramIntakeValue(changedTag)).toThrow()

      process.env.SETTINGS_ENCRYPTION_KEY = 'different-test-key'
      expect(() => decryptTelegramIntakeValue(encrypted)).toThrow()
    } finally {
      if (original === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY
      else process.env.SETTINGS_ENCRYPTION_KEY = original
      if (originalAlias === undefined) delete process.env.SETTINGS_ENC_KEY
      else process.env.SETTINGS_ENC_KEY = originalAlias
    }
  })

  test('rejects plaintext and malformed ciphertext instead of falling back to raw JSON', () => {
    expect(() => decryptTelegramIntakeValue('{"shop":"not encrypted"}')).toThrow()
    expect(() => decryptTelegramIntakeValue('enc:telegram-intake:v1:bad')).toThrow()
  })
})
