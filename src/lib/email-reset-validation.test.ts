import assert from 'node:assert/strict'
import test from 'node:test'
import { emailPasswordResetVerificationSchema } from './email-reset-validation'

const validPayload = {
  email: 'merchant@example.com',
  code: '123456',
  newPassword: 'A-new-strong-password-42',
}

test('accepts a six-digit email reset code', () => {
  assert.equal(emailPasswordResetVerificationSchema.safeParse(validPayload).success, true)
})

test('trims surrounding whitespace before validating a six-digit code', () => {
  assert.equal(emailPasswordResetVerificationSchema.safeParse({
    ...validPayload,
    code: ' 123456 ',
  }).success, true)
})

test('rejects codes with non-digits or the wrong number of digits', () => {
  for (const code of ['12345', '1234567', '12a456', '\\123456', '']) {
    assert.equal(emailPasswordResetVerificationSchema.safeParse({
      ...validPayload,
      code,
    }).success, false, 'rejects invalid code: ' + JSON.stringify(code))
  }
})
