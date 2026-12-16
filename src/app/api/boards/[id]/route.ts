import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

const boardNameSchema = z.string()
  .trim()
  .min(1)
  .max(48)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Board names cannot contain control characters')

function nameKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase('en-US')
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error as { code?: unknown }).code === code
}

export async function PATCH(request: Request, context: RouteContext) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await context.params
    const body = await parseBody(request, z.object({ name: boardNameSchema }))
    const normalizedName = body.name.normalize('NFKC').trim()
    const updated = await db.productBoard.updateMany({
      where: { id, ownerId: user.id },
      data: { name: normalizedName, nameKey: nameKey(normalizedName) },
    }).catch((error: unknown) => {
      if (isPrismaCode(error, 'P2002')) throw new ApiError(409, 'You already have a board with that name.')
      throw error
    })
    if (updated.count === 0) {
      const exists = await db.productBoard.findFirst({ where: { id, ownerId: user.id }, select: { id: true } })
      if (!exists) throw new ApiError(404, 'Board not found.')
    }
    const board = await db.productBoard.findFirst({
      where: { id, ownerId: user.id },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    })
    if (!board) throw new ApiError(404, 'Board not found.')
    return jsonOk({ board })
  })
}

export async function DELETE(_request: Request, context: RouteContext) {
  return route(async () => {
    const user = await requireUser()
    const { id } = await context.params
    const deleted = await db.productBoard.deleteMany({ where: { id, ownerId: user.id } })
    if (deleted.count === 0) throw new ApiError(404, 'Board not found.')
    return jsonOk({ deleted: true })
  })
}
