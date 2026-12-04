import { createHash } from 'node:crypto'

const SESSION_HASH_PREFIX = 'sha256:'

/** Versioned digest stored in PostgreSQL; the raw bearer credential is never persisted. */
export function hashSessionToken(token: string): string {
  return SESSION_HASH_PREFIX + createHash('sha256').update(token, 'utf8').digest('hex')
}

export function isHashedSessionTokenId(value: string): boolean {
  return value.startsWith(SESSION_HASH_PREFIX) && /^[a-f0-9]{64}$/i.test(value.slice(SESSION_HASH_PREFIX.length))
}
