import { route, jsonOk, requireSeller } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const programme = await db.wholesaleProgramme.findUnique({ where: { wholesalerId: user.id }, select: { id: true } })
    if (!programme) return jsonOk({ applications: [] })
    const applications = await db.retailerApplication.findMany({
      where: { programmeId: programme.id },
      include: {
        retailer: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true, phone: true, county: true, area: true, description: true } } } },
        conversation: { select: { id: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    })
    return jsonOk({ applications: applications.map((application) => ({
      id: application.id, status: application.status, conversationId: application.conversation?.id ?? null,
      businessName: application.businessNameSnapshot,
      businessPhone: application.businessPhoneSnapshot,
      businessArea: application.businessAreaSnapshot,
      submittedAt: application.submittedAt,
      decidedAt: application.decidedAt,
      answers: application.answers,
      informationRequest: application.informationRequest,
      decisionReason: application.decisionReason,
      reviewerNote: application.reviewerNote,
      reapplyAt: application.reapplyAt,
      retailer: application.retailer,
      events: application.events.filter((event) => event.visibility === 'PUBLIC').map((event) => ({ id: event.id, eventType: event.eventType, message: event.message, createdAt: event.createdAt })),
    })) })
  })
}
