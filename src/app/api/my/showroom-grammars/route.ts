import { z } from 'zod'
import { route, jsonOk, parseBody, requireSeller } from '@/lib/api'
import { db } from '@/lib/db'

const grammarIds = ['EDITORIAL', 'AISLE', 'SPECIFICATION', 'ROOM'] as const
const grammarBindingSchema = z.object({
  categoryKey: z.string().trim().min(2).max(80).transform((value) =>
    value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  ),
  grammarId: z.enum(grammarIds),
}).strict().refine((value) => value.categoryKey.length >= 2, {
  message: 'Enter a valid category name.',
  path: ['categoryKey'],
})

/**
 * Category grammar assignments are merchant-owned. Inference only proposes a
 * value; this endpoint records a binding after an explicit merchant action.
 */
export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const bindings = await db.showroomCategoryGrammar.findMany({
      where: { userId: user.id },
      orderBy: { categoryKey: 'asc' },
      select: {
        id: true, categoryKey: true, grammarId: true, source: true,
        confirmedAt: true, createdAt: true, updatedAt: true,
      },
    })
    return jsonOk({ bindings: bindings.map((binding) => ({
      ...binding,
      confirmedAt: binding.confirmedAt?.toISOString() ?? null,
      createdAt: binding.createdAt.toISOString(),
      updatedAt: binding.updatedAt.toISOString(),
    })) })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in as the shop owner to set category merchandising.')
    const data = await parseBody(request, grammarBindingSchema)
    const now = new Date()
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.showroomCategoryGrammar.findUnique({
        where: { userId_categoryKey: { userId: user.id, categoryKey: data.categoryKey } },
        select: { grammarId: true },
      })
      const binding = await tx.showroomCategoryGrammar.upsert({
        where: { userId_categoryKey: { userId: user.id, categoryKey: data.categoryKey } },
        create: {
          userId: user.id,
          categoryKey: data.categoryKey,
          grammarId: data.grammarId,
          source: 'MERCHANT_CONFIRMED',
          confirmedAt: now,
          createdByUserId: user.id,
        },
        update: {
          grammarId: data.grammarId,
          source: 'MERCHANT_CONFIRMED',
          confirmedAt: now,
          createdByUserId: user.id,
        },
      })
      const changed = previous?.grammarId !== data.grammarId
      await tx.showroomGrammarAudit.create({
        data: {
          ownerId: user.id,
          actorUserId: user.id,
          categoryKey: data.categoryKey,
          previousGrammarId: previous?.grammarId ?? null,
          grammarId: data.grammarId,
          action: previous ? (changed ? 'CHANGED' : 'MERCHANT_CONFIRMED') : 'CREATED',
        },
      })
      return binding
    })
    return jsonOk({
      binding: {
        id: result.id,
        categoryKey: result.categoryKey,
        grammarId: result.grammarId,
        source: result.source,
        confirmedAt: result.confirmedAt?.toISOString() ?? null,
        updatedAt: result.updatedAt.toISOString(),
      },
    })
  })
}
