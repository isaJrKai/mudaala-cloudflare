// One-time, resumable backfill of legacy raw session primary keys to SHA-256 IDs.
// Run only after the hash-aware Worker is deployed:
//   npm run db:hash-sessions
// A rollback to the pre-hash Worker invalidates migrated sessions; users sign in again.
// This script logs counts only; it never prints session credentials.

import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { hashSessionToken, isLegacySessionToken } from '../src/lib/session-token'

const BATCH_SIZE = 500
const HASH_PREFIX = 'sha256:'
const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL
if (!connectionString) throw new Error('Set DIRECT_URL or DATABASE_URL before running the session hash backfill')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 5_000 }) })

async function main() {
  let migrated = 0
  for (;;) {
    const rows = await db.session.findMany({
      where: { id: { not: { startsWith: HASH_PREFIX } } },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    })
    if (rows.length === 0) break

    for (const row of rows) {
      if (!isLegacySessionToken(row.id)) {
        throw new Error('Unexpected legacy session identifier format; stopping without changing this batch')
      }
    }

    // Changing only the Session primary key is safe because no other model
    // references Session.id. The script is resumable: migrated rows leave the
    // legacy query, and each batch is atomic.
    await db.$transaction(
      rows.map((row) => db.session.updateMany({
        where: { id: row.id },
        data: { id: hashSessionToken(row.id) },
      })),
    )
    migrated += rows.length
    console.log(`Migrated ${migrated} legacy session rows so far`)
  }

  const remaining = await db.session.count({ where: { id: { not: { startsWith: HASH_PREFIX } } } })
  if (remaining !== 0) throw new Error(`Session hash backfill incomplete: ${remaining} legacy rows remain`)
  console.log(`Session hash backfill complete. Migrated ${migrated} rows; no unhashed sessions remain.`)
}

main()
  .catch((error) => {
    console.error('Session hash backfill failed:', error instanceof Error ? error.message : 'unknown error')
    process.exitCode = 1
  })
  .finally(async () => {
    await db.$disconnect()
  })
