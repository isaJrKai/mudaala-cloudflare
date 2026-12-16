import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error as { code?: unknown }).code === code
}

export async function POST(request: Request, context: RouteContext) {
  return route(async () => {
    const user = await requireUser()
    const { id: boardId } = await context.params
    const body = await parseBody(request, z.object({ listingId: z.string().min(1).max(128) }))

    try {
      const added = await db.$transaction(async (tx) => {
        const board = await tx.productBoard.findFirst({
          where: { id: boardId, ownerId: user.id },
          select: { id: true },
        })
        if (!board) throw new ApiError(404, 'Board not found.')
        const saved = await tx.savedProduct.findUnique({
          where: { userId_listingId: { userId: user.id, listingId: body.listingId } },
          select: { id: true },
        })
        if (!saved) throw new ApiError(404, 'Save this product before adding it to a board.')

        const existing = await tx.productBoardItem.findUnique({
          where: { boardId_savedProductId: { boardId, savedProductId: saved.id } },
          select: { id: true },
        })
        if (existing) return false

        const count = await tx.productBoardItem.count({ where: { boardId, ownerId: user.id } })
        if (count >= 40) throw new ApiError(409, 'A board can contain up to 40 saved products.')

        const result = await tx.productBoardItem.createMany({
          data: [{ boardId, ownerId: user.id, savedProductId: saved.id }],
          skipDuplicates: true,
        })
        return result.count === 1
      }, { isolationLevel: 'Serializable' })
      return jsonOk({ added }, added ? 201 : 200)
    } catch (error) {
      if (isPrismaCode(error, 'P2034')) throw new ApiError(409, 'This board changed in another session. Refresh and try again.')
      if (isPrismaCode(error, 'P2002')) return jsonOk({ added: false }, 200)
      throw error
    }
  })
}

export async function DELETE(request: Request, context: RouteContext) {
  return route(async () => {
    const user = await requireUser()
    const { id: boardId } = await context.params
    const body = await parseBody(request, z.object({ listingId: z.string().min(1).max(128) }))

    const board = await db.productBoard.findFirst({
      where: { id: boardId, ownerId: user.id },
      select: { id: true },
    })
    if (!board) throw new ApiError(404, 'Board not found.')
    const saved = await db.savedProduct.findUnique({
      where: { userId_listingId: { userId: user.id, listingId: body.listingId } },
      select: { id: true },
    })
    if (saved) {
      await db.productBoardItem.deleteMany({
        where: { boardId, ownerId: user.id, savedProductId: saved.id },
      })
    }
    return jsonOk({ removed: true })
  })
}
