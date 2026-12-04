import { createHash } from 'node:crypto'

/** Store only a one-way digest of the bearer credential in PostgreSQL. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}
