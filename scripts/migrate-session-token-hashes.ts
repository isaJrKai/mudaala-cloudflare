// One-time, resumable backfill for missing session token digests.
// Run only after a verified backup/restore point has been approved:
//   npx tsx scripts/migrate-session-token-hashes.ts
// This script logs counts only; it never prints session credentials.

import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { hashSessionToken, isLegacySessionToken } from '../src/lib/session-token'

const BATCH_SIZE = 500
const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL
if (!connectionString) throw new Error('Set DIRECT_URL or DATABASE_URL before running the session hash backfill')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 5_000 }) })

async function main() {
  let migrated = 0
  for (;;) {
    const rows = await db.session.findMany({
      where: { tokenHash: null },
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

    // updateMany makes this safe against a user request upgrading the same row
    // concurrently after the batch was read. Already-upgraded rows count as 0.
    const results = await db.$transaction(
      rows.map((row) => db.session.updateMany({
        where: { id: row.id },
        where: { id: row.id, tokenHash: null },
        data: { tokenHash: hashSessionToken(row.id) },
      })),
    )
    migrated += results.reduce((total, result) => total + result.count, 0)
    console.log(`Migrated ${migrated} legacy session rows so far`)
  }

  const remaining = await db.session.count({ where: { tokenHash: null } })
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
