import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  createTotpCodeForTest,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchingTotpCounter,
  normalizeRecoveryCode,
} from './admin-mfa'

describe('administrator authenticator MFA primitives', () => {
  it('generates Base32 secrets with at least 160 bits of entropy', () => {
    const secret = generateTotpSecret()
    assert.match(secret, /^[A-Z2-7]{32}$/)
  })

  it('matches the current TOTP time counter and rejects malformed or incorrect codes', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    const now = 1_700_000_000_000
    const code = createTotpCodeForTest(secret, now)
    assert.equal(matchingTotpCounter(secret, code, now), Math.floor(now / 30_000))
    // RFC 6238 SHA-1 test vector (59 seconds, six digits).
    assert.equal(createTotpCodeForTest(secret, 59_000), '287082')
    assert.equal(matchingTotpCounter(secret, 'not-a-code', now), null)
    assert.equal(matchingTotpCounter(secret, '000000', now), null)
  })

  it('accepts a one-step clock drift but not a code outside the configured window', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    const now = 1_700_000_000_000
    const priorCode = createTotpCodeForTest(secret, now - 30_000)
    assert.equal(matchingTotpCounter(secret, priorCode, now), Math.floor(now / 30_000) - 1)
    const oldCode = createTotpCodeForTest(secret, now - 90_000)
    assert.equal(matchingTotpCounter(secret, oldCode, now), null)
  })

  it('encrypts the shared secret with authenticated encryption and rejects tampering', () => {
    const previous = process.env.SETTINGS_ENCRYPTION_KEY
    process.env.SETTINGS_ENCRYPTION_KEY = 'a'.repeat(64)
    try {
      const encoded = encryptTotpSecret('JBSWY3DPEHPK3PXP')
      assert.equal(decryptTotpSecret(encoded), 'JBSWY3DPEHPK3PXP')
      const parts = encoded.split(':')
      const originalTag = parts[2]!
      parts[2] = (originalTag[0] === 'A' ? 'B' : 'A') + originalTag.slice(1)
      assert.throws(() => decryptTotpSecret(parts.join(':')))
    } finally {
      if (previous === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY
      else process.env.SETTINGS_ENCRYPTION_KEY = previous
    }
  })

  it('requires the configured master key but remains compatible with the existing legacy key contract', () => {
    const previous = process.env.SETTINGS_ENCRYPTION_KEY
    const previousAlias = process.env.SETTINGS_ENC_KEY
    try {
      delete process.env.SETTINGS_ENCRYPTION_KEY
      delete process.env.SETTINGS_ENC_KEY
      assert.throws(() => encryptTotpSecret('JBSWY3DPEHPK3PXP'))

      // Existing Mudaala encrypted-settings helpers derive a fixed-width key
      // from the configured value instead of requiring a particular text length.
      process.env.SETTINGS_ENC_KEY = 'legacy-settings-key'
      const encoded = encryptTotpSecret('JBSWY3DPEHPK3PXP')
      assert.equal(decryptTotpSecret(encoded), 'JBSWY3DPEHPK3PXP')
    } finally {
      if (previous === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY
      else process.env.SETTINGS_ENCRYPTION_KEY = previous
      if (previousAlias === undefined) delete process.env.SETTINGS_ENC_KEY
      else process.env.SETTINGS_ENC_KEY = previousAlias
    }
  })

  it('creates one-use recovery codes with strict normalization and user binding', () => {
    const codes = generateRecoveryCodes()
    assert.equal(codes.length, 10)
    assert.ok(codes.every(code => normalizeRecoveryCode(code)?.length === 32))
    assert.notEqual(hashRecoveryCode('user-a', codes[0]!), hashRecoveryCode('user-b', codes[0]!))
    assert.equal(normalizeRecoveryCode('not-a-recovery-code'), null)
  })
})
