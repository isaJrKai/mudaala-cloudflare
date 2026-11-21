import { route, jsonOk, requireUser } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const user = await requireUser('Sign in to track your retailer applications')
    const applications = await db.wholesaleApplication.findMany({
      where: { retailerId: user.id },
      include: {
        programme: {
          select: {
            id: true, title: true, description: true, status: true, requirements: true,
            wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true } } } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    })
    return jsonOk({
      applications: applications.map((application) => ({
        ...application,
        requirements: application.requirementsSnapshot,
        programme: {
          ...application.programme,
          wholesalerName: application.programme.wholesaler.profile?.businessName?.trim() || application.programme.wholesaler.name,
        },
      })),
    })
  })
}
