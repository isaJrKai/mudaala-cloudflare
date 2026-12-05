/**
 * Conservative, additive conversion of legacy Listing.attributes JSON.
 *
 * Default: dry-run only. Existing typed attributes are never overwritten.
 * Only scalar strings, finite numbers and booleans are mapped. Units are never
 * guessed, nested values are skipped, and price tiers are not inferred.
 *
 * Dry run: npx tsx scripts/backfill-merchandising-attributes.ts
 * Apply:    MUDAALA_ALLOW_MERCHANDISING_BACKFILL=YES MUDAALA_BACKUP_VERIFIED=YES npx tsx scripts/backfill-merchandising-attributes.ts --apply
 */
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required')
const apply = process.argv.includes('--apply')
if (apply && (process.env.MUDAALA_ALLOW_MERCHANDISING_BACKFILL !== 'YES' || process.env.MUDAALA_BACKUP_VERIFIED !== 'YES')) {
  throw new Error('Refusing to write. Review the dry-run, verify a restorable database backup, then set MUDAALA_ALLOW_MERCHANDISING_BACKFILL=YES and MUDAALA_BACKUP_VERIFIED=YES.')
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 3 }) })

function mapScalar(key: string, value: unknown): { key: string; label: string; valueType: 'TEXT' | 'NUMBER' | 'BOOLEAN'; textValue: string | null; numericValue: number | null; booleanValue: boolean | null; unit: null } | null {
  const normalizedKey = key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (!normalizedKey || normalizedKey.length > 64 || ['brand', 'model', 'sku'].includes(normalizedKey)) return null
  const label = key.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 80)
  if (!label) return null
  if (typeof value === 'string') {
    const textValue = value.trim()
    if (!textValue || textValue.length > 240) return null
    return { key: normalizedKey, label, valueType: 'TEXT', textValue, numericValue: null, booleanValue: null, unit: null }
  }
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 999_999_999_999) {
    return { key: normalizedKey, label, valueType: 'NUMBER', textValue: null, numericValue: value, booleanValue: null, unit: null }
  }
  if (typeof value === 'boolean') {
    return { key: normalizedKey, label, valueType: 'BOOLEAN', textValue: null, numericValue: null, booleanValue: value, unit: null }
  }
  return null
}

async function main() {
  let cursor: string | undefined
  let scanned = 0
  let eligible = 0
  let skipped = 0
  let written = 0
  do {
    const listings = await db.listing.findMany({
      where: { type: 'OFFER' },
      select: { id: true, attributes: true },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    })
    if (!listings.length) break
    const existingRows = await db.listingAttribute.findMany({ where: { listingId: { in: listings.map((listing) => listing.id) } }, select: { listingId: true, key: true } })
    const existingByListing = new Map<string, Set<string>>()
    for (const row of existingRows) {
      const keys = existingByListing.get(row.listingId) ?? new Set<string>()
      keys.add(row.key)
      existingByListing.set(row.listingId, keys)
    }
    for (const listing of listings) {
      scanned += 1
      const raw = listing.attributes
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { skipped += 1; continue }
      const existing = existingByListing.get(listing.id) ?? new Set<string>()
      const mapped = Object.entries(raw as Record<string, unknown>)
        .map(([key, value]) => mapScalar(key, value))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .filter((item) => !existing.has(item.key))
        .slice(0, Math.max(0, 40 - existing.size))
      const invalidCount = Object.keys(raw as object).length - mapped.length
      skipped += Math.max(0, invalidCount)
      if (!mapped.length) continue
      eligible += mapped.length
      if (apply) {
        const now = new Date()
        const result = await db.listingAttribute.createMany({
          data: mapped.map((attribute, index) => ({
            listingId: listing.id,
            ...attribute,
            displayOrder: existing.size + index,
            createdAt: now,
            updatedAt: now,
          })),
          skipDuplicates: true,
        })
        written += result.count
      }
    }
    cursor = listings[listings.length - 1]?.id
  } while (cursor)

  const report = { mode: apply ? 'APPLY' : 'DRY_RUN', scannedListings: scanned, eligibleAttributes: eligible, skippedValues: skipped, insertedAttributes: written }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
}

main().catch((error) => {
  process.stderr.write(String(error) + '\n')
  process.exitCode = 1
}).finally(async () => {
  await db.$disconnect()
})
