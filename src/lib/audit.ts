import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'

type AuditActorClient = Pick<Prisma.TransactionClient, 'auditActor' | '$executeRaw'>

/** Resolve a user to a stable opaque audit actor reference without UPDATE rights. */
export async function auditActorRef(client: AuditActorClient, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null
  await client.$executeRaw`
    INSERT INTO "AuditActor" ("id", "userId", "createdAt")
    VALUES (${'actor_' + randomUUID()}, ${userId}, CURRENT_TIMESTAMP)
    ON CONFLICT ("userId") DO NOTHING
  `
  const actor = await client.auditActor.findUnique({ where: { userId }, select: { id: true } })
  if (!actor) throw new Error('Could not resolve the audit actor reference')
  return actor.id
}
