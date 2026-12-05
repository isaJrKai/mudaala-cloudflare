import { describe, expect, it } from 'bun:test'
import { safeErrorLogMetadata } from './safe-error-log'

describe('safe API error log metadata', () => {
  it('never returns an exception message, stack, or attached request data', () => {
    const error = new Error('postgres://user:secret@db.example/app?token=private')
    Object.assign(error, { requestBody: { password: 'do-not-log' }, code: 'P1001' })

    const metadata = safeErrorLogMetadata(error)

    expect(metadata).toEqual({ name: 'Error', code: 'P1001' })
    expect(JSON.stringify(metadata)).not.toContain('secret')
    expect(JSON.stringify(metadata)).not.toContain('private')
    expect(JSON.stringify(metadata)).not.toContain('do-not-log')
  })

  it('normalises attacker-controlled or malformed error names', () => {
    const error = new Error('sensitive')
    error.name = 'DatabaseError\\npassword=hunter2'

    expect(safeErrorLogMetadata(error)).toEqual({ name: 'Error' })
  })

  it('keeps recognised SQLSTATE codes but rejects arbitrary code strings', () => {
    const sqlError = Object.assign(new Error('sensitive'), { code: '23505' })
    const malformed = Object.assign(new Error('sensitive'), { code: 'token=private' })

    expect(safeErrorLogMetadata(sqlError)).toEqual({ name: 'Error', code: '23505' })
    expect(safeErrorLogMetadata(malformed)).toEqual({ name: 'Error' })
  })

  it('handles non-Error throws without stringifying them', () => {
    expect(safeErrorLogMetadata({ password: 'private' })).toEqual({ name: 'UnknownError' })
  })
})
