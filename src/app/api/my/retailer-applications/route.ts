import { route, jsonOk, requireUser } from '@/lib/api'
import { db } from '@/lib/db'

export async function GET() {
  return route(async () => {
    const retailer = await requireUser('Sign in to see your retailer applications')
    const applications = await db.retailerApplication.findMany({
      where: { retailerId: retailer.id },
      include: {
        programme: {
          include: {
            wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true, phone: true, whatsapp: true, county: true, area: true } } } },
            products: { where: { isActive: true }, include: { listing: { select: { id: true, title: true, category: true, photos: true } } } },
          },
        },
        partnership: true,
        events: { where: { visibility: 'PUBLIC' }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    })
    return jsonOk({ applications: applications.map((application) => {
      const allowed = Array.isArray(application.partnership?.allowedListingIds)
        ? application.partnership.allowedListingIds.filter((item): item is string => typeof item === 'string')
        : []
      const privateProducts = application.partnership && ['ACTIVE', 'CONDITIONAL'].includes(application.partnership.status)
        ? application.programme.products.filter((item) => allowed.includes(item.listingId)).map((item) => ({
            listingId: item.listing.id, title: item.listing.title, category: item.listing.category,
            photos: (() => { try { return JSON.parse(item.listing.photos) } catch { return [] } })(),
            wholesalePrice: Number(item.wholesalePrice),
            minimumQuantity: Number(item.minimumQuantity),
            packIncrement: Number(item.packIncrement),
          }))
        : []
      return {
        id: application.id, status: application.status,
        businessName: application.businessNameSnapshot,
        submittedAt: application.submittedAt, decidedAt: application.decidedAt,
        answers: application.answers,
        informationRequest: application.informationRequest,
        decisionReason: application.decisionReason,
        reapplyAt: application.reapplyAt,
        events: application.events.map((event) => ({ id: event.id, eventType: event.eventType, message: event.message, createdAt: event.createdAt })),
        wholesaler: {
          id: application.programme.wholesaler.id,
          name: application.programme.wholesaler.profile?.businessName?.trim() || application.programme.wholesaler.name,
          photoUrl: application.programme.wholesaler.profile?.photoUrl ?? null,
          phone: application.programme.wholesaler.profile?.phone ?? null,
          whatsapp: application.programme.wholesaler.profile?.whatsapp ?? null,
          county: application.programme.wholesaler.profile?.county ?? null,
          area: application.programme.wholesaler.profile?.area ?? null,
        },
        programme: {
          id: application.programme.id,
          title: application.programme.title,
          description: application.programme.description,
          serviceArea: application.programme.serviceArea,
          openingOrderMinimum: application.partnership?.openingOrderMinimum === null || !application.partnership
            ? null : Number(application.partnership.openingOrderMinimum),
          reorderOrderMinimum: application.partnership?.reorderOrderMinimum === null || !application.partnership
            ? null : Number(application.partnership.reorderOrderMinimum),
        },
        partnership: application.partnership ? {
          status: application.partnership.status,
          paymentMethod: application.partnership.paymentMethod,
          conditionText: application.partnership.conditionText,
          products: privateProducts,
        } : null,
      }
    }) })
  })
}
