import { createHash } from 'node:crypto'

const SESSION_HASH_PREFIX = 'sha256:'

/** Versioned digest stored as the Session.id primary key; the raw bearer token is never persisted. */
export function hashSessionToken(token: string): string {
  return SESSION_HASH_PREFIX + createHash('sha256').update(token, 'utf8').digest('hex')
}

/** Only pre-digest session IDs use the original random 32-byte lowercase hex format. */
export function isLegacySessionToken(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token)
}
