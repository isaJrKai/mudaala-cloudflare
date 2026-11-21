import { route, jsonOk, requireUser } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const user = await requireUser('Sign in to explore retailer partnerships')
    const programmes = await db.wholesaleProgramme.findMany({
      where: {
        status: 'PUBLISHED',
        wholesalerId: { not: user.id },
        wholesaler: { suspendedAt: null, profile: { is: { isSeed: false, moderationStatus: 'ACTIVE' } } },
      },
      include: {
        wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true, area: true, county: true, category: true, photoUrl: true } } } },
        applications: { where: { retailerId: user.id }, select: { id: true, status: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    })
    return jsonOk({
      programmes: programmes.map((programme) => ({
        id: programme.id,
        title: programme.title,
        description: programme.description,
        requirements: programme.requirements,
        benefits: programme.benefits,
        termsText: programme.termsText,
        wholesaler: {
          id: programme.wholesaler.id,
          name: programme.wholesaler.profile?.businessName?.trim() || programme.wholesaler.name,
          area: programme.wholesaler.profile?.area,
          county: programme.wholesaler.profile?.county,
          category: programme.wholesaler.profile?.category,
          photoUrl: programme.wholesaler.profile?.photoUrl,
        },
        application: programme.applications[0] ?? null,
      })),
    })
  })
}
