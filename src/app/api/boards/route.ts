import { z } from 'zod'
import { ApiError, jsonOk, parseBody, requireUser, route } from '@/lib/api'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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

export async function GET() {
  return route(async () => {
    const user = await requireUser()
    const boards = await db.productBoard.findMany({
      where: { ownerId: user.id },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        createdAt: true,
        updatedAt: true,
        items: {
          orderBy: { createdAt: 'desc' },
          select: { savedProduct: { select: { listingId: true } } },
        },
      },
    })
    return jsonOk({
      boards: boards.map((board) => ({
        id: board.id,
        name: board.name,
        createdAt: board.createdAt,
        updatedAt: board.updatedAt,
        listingIds: board.items.map((item) => item.savedProduct.listingId),
        itemCount: board.items.length,
      })),
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireUser()
    const body = await parseBody(request, z.object({ name: boardNameSchema }))
    const normalizedName = body.name.normalize('NFKC').trim()
    try {
      const board = await db.$transaction(async (tx) => {
        const count = await tx.productBoard.count({ where: { ownerId: user.id } })
        if (count >= 12) throw new ApiError(409, 'You can create up to 12 boards.')
        return tx.productBoard.create({
          data: { ownerId: user.id, name: normalizedName, nameKey: nameKey(normalizedName) },
          select: { id: true, name: true, createdAt: true, updatedAt: true },
        })
      }, { isolationLevel: 'Serializable' })
      return jsonOk({ board }, 201)
    } catch (error) {
      if (isPrismaCode(error, 'P2002')) throw new ApiError(409, 'You already have a board with that name.')
      if (isPrismaCode(error, 'P2034')) throw new ApiError(409, 'Your boards changed in another session. Refresh and try again.')
      throw error
    }
  })
}
