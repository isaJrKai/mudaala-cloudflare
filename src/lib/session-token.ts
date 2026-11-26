import { createHash } from 'node:crypto'

/**
 * Persist only a digest of an opaque, high-entropy session token.
 * The browser keeps the raw token; the database stores this SHA-256 digest.
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}
