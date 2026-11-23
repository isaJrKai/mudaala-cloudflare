import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { stockMovementSchema } from '@/lib/business-records'
import { decodeCursor, encodeCursor } from '@/lib/pagination'

type Context = { params: Promise<{ id: string }> }

function sameOperation(
  movement: { userId: string; productId: string; type: string; quantityDelta: { toString(): string }; note: string | null },
  input: { userId: string; productId: string; type: string; quantityDelta: string; note: string | null },
): boolean {
  return movement.userId === input.userId
    && movement.productId === input.productId
    && movement.type === input.type
    && Number(movement.quantityDelta).toFixed(3) === Number(input.quantityDelta).toFixed(3)
    && movement.note === input.note
}

function conflict() {
  throw new ApiError(409, 'This stock adjustment key has already been used for a different operation.')
}

export async function GET(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const product = await db.businessProduct.findFirst({ where: { id, userId: user.id }, select: { id: true } })
    if (!product) throw new ApiError(404, 'Product not found')

    const url = new URL(request.url)
    const rawLimit = Number(url.searchParams.get('limit') || 50)
    const limit = Number.isInteger(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50
    const rawCursor = url.searchParams.get('cursor')
    const cursor = rawCursor ? decodeCursor(rawCursor, 2) : null
    if (rawCursor && !cursor) throw new ApiError(400, 'Invalid stock-history cursor')
    const cursorDate = cursor ? new Date(cursor[0]!) : null
    if (cursorDate && Number.isNaN(cursorDate.getTime())) throw new ApiError(400, 'Invalid stock-history cursor')

    const movements = await db.stockMovement.findMany({
      where: {
        userId: user.id,
        productId: id,
        ...(cursor && cursorDate ? {
          OR: [
            { createdAt: { lt: cursorDate } },
            { createdAt: cursorDate, id: { lt: cursor[1]! } },
          ],
        } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })
    const hasMore = movements.length > limit
    const page = hasMore ? movements.slice(0, limit) : movements
    const last = page[page.length - 1]
    return jsonOk({
      movements: page.map((movement) => ({
        ...movement,
        quantityDelta: Number(movement.quantityDelta),
        createdAt: movement.createdAt.toISOString(),
      })),
      nextCursor: hasMore && last ? encodeCursor([last.createdAt.toISOString(), last.id]) : null,
    })
  })
}

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const user = await requireSeller()
    const { id } = await context.params
    const data = await parseBody(request, stockMovementSchema)
    const add = data.type === 'RESTOCK' || data.type === 'RETURN' ||
      ((data.type === 'ADJUSTMENT' || data.type === 'CORRECTION') && data.direction === 'ADD')
    const delta = add ? data.quantity : -data.quantity
    const operation = {
      userId: user.id,
      productId: id,
      type: data.type,
      quantityDelta: delta.toFixed(3),
      note: data.note?.trim() || null,
    }

    if (data.idempotencyKey) {
      const previous = await db.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
      if (previous) {
        if (!sameOperation(previous, operation)) conflict()
        return jsonOk({
          movement: { ...previous, quantityDelta: Number(previous.quantityDelta), createdAt: previous.createdAt.toISOString() },
          replayed: true,
        })
      }
    }

    let result: { movement: Awaited<ReturnType<typeof db.stockMovement.create>>; replayed: boolean }
    try {
      result = await db.$transaction(async (tx) => {
        if (data.idempotencyKey) {
          const previous = await tx.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
          if (previous) {
            if (!sameOperation(previous, operation)) conflict()
            return { movement: previous, replayed: true }
          }
        }

        const product = await tx.businessProduct.findFirst({
          where: { id, userId: user.id, archived: false },
          select: { id: true },
        })
        if (!product) throw new ApiError(404, 'Active product not found')

        const changed = await tx.businessProduct.updateMany({
          where: {
            id,
            userId: user.id,
            ...(delta < 0 ? { stockOnHand: { gte: data.quantity.toFixed(3) } } : {}),
          },
          data: { stockOnHand: delta > 0 ? { increment: data.quantity.toFixed(3) } : { decrement: data.quantity.toFixed(3) } },
        })
        if (changed.count !== 1) throw new ApiError(409, 'There is not enough recorded stock for that adjustment')

        const movement = await tx.stockMovement.create({
          data: {
            ...operation,
            idempotencyKey: data.idempotencyKey ?? null,
          },
        })
        return { movement, replayed: false }
      })
    } catch (error) {
      if (data.idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const previous = await db.stockMovement.findUnique({ where: { idempotencyKey: data.idempotencyKey } })
        if (previous) {
          if (!sameOperation(previous, operation)) conflict()
          return jsonOk({
            movement: { ...previous, quantityDelta: Number(previous.quantityDelta), createdAt: previous.createdAt.toISOString() },
            replayed: true,
          })
        }
      }
      throw error
    }

    return jsonOk({
      movement: {
        ...result.movement,
        quantityDelta: Number(result.movement.quantityDelta),
        createdAt: result.movement.createdAt.toISOString(),
      },
      replayed: result.replayed,
    }, result.replayed ? 200 : 201)
  })
}
