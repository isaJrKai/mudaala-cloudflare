import { route, jsonOk, requireSeller } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const programme = await db.wholesaleProgramme.findUnique({
      where: { wholesalerId: user.id },
      select: { id: true },
    })
    if (!programme) return jsonOk({ applications: [] })
    const applications = await db.wholesaleApplication.findMany({
      where: { programmeId: programme.id },
      include: {
        retailer: { select: { id: true, name: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    })
    return jsonOk({ applications })
  })
}
