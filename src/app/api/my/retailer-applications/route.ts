import { route, jsonOk, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { effectiveSupplierAvailability } from '@/lib/merchant-operations'

export async function GET() {
  return route(async () => {
    const retailer = await requireUser('Sign in to see your retailer applications')
    const applications = await db.retailerApplication.findMany({
      where: { retailerId: retailer.id },
      include: {
        programme: {
          include: {
            wholesaler: { select: { id: true, name: true, profile: { select: { businessName: true, photoUrl: true, phone: true, whatsapp: true, county: true, area: true } } } },
            criteria: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
          },
        },
        partnership: true,
        events: { where: { visibility: 'PUBLIC' }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    })
    const availabilityIds = [...new Set(applications.flatMap((application) => {
      const raw = application.partnership?.allowedProductIds
      return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
    }))]
    const availabilitySupplierIds = [...new Set(applications.map((application) => application.programme.wholesalerId))]
    const supplierAvailabilityRows = availabilityIds.length
      ? await db.supplierCatalogueItem.findMany({
          where: { id: { in: availabilityIds }, supplierId: { in: availabilitySupplierIds } },
          select: { id: true, availabilityStatus: true, availableQuantity: true, availabilityConfirmedAt: true, availabilityExpiresAt: true },
        })
      : []
    const supplierAvailabilityById = new Map(supplierAvailabilityRows.map((item) => [item.id, item]))

    return jsonOk({ applications: applications.map((application) => {
      const savedTerms = application.partnership?.termsSnapshot
      const supplierContactUnlocked = Boolean(application.partnership?.acceptedTermsAt)
      const allowedFromTerms = savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms)
        ? ('allowedProductIds' in savedTerms && Array.isArray(savedTerms.allowedProductIds)
            ? savedTerms.allowedProductIds
            : 'allowedListingIds' in savedTerms && Array.isArray(savedTerms.allowedListingIds)
              ? savedTerms.allowedListingIds
              : null)
        : null
      const allowedSource = allowedFromTerms ?? application.partnership?.allowedProductIds
      const allowed = Array.isArray(allowedSource)
        ? allowedSource.filter((item): item is string => typeof item === 'string')
        : []
      const savedProductTerms = savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms) && 'products' in savedTerms && Array.isArray(savedTerms.products)
        ? savedTerms.products
        : []
      const savedRequirementTerms = savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms) && 'requirements' in savedTerms && Array.isArray(savedTerms.requirements)
        ? savedTerms.requirements
        : []
      const partnershipCriteria = application.partnership && savedRequirementTerms.length
        ? savedRequirementTerms.filter((item): item is { id: string; title: string; description: string; importance: string; timing: string; evidenceType: string } =>
            typeof item === 'object' && item !== null &&
            'id' in item && typeof item.id === 'string' &&
            'title' in item && typeof item.title === 'string' &&
            'description' in item && typeof item.description === 'string' &&
            'importance' in item && typeof item.importance === 'string' &&
            'timing' in item && typeof item.timing === 'string' &&
            'evidenceType' in item && typeof item.evidenceType === 'string')
        : application.programme.criteria.map((item) => ({
            id: item.id, title: item.title, description: item.description,
            importance: item.importance, timing: item.timing, evidenceType: item.evidenceType,
          }))
      const offeredProducts = application.partnership && ['PENDING_ACCEPTANCE', 'ACTIVE', 'CONDITIONAL'].includes(application.partnership.status)
        ? savedProductTerms
          .filter((item): item is { listingId: string; title: string; category: string; photos: string; description?: string; listedPrice: string | null; unit: string | null; wholesalePrice: string; minimumQuantity: string; packIncrement: string } =>
            typeof item === 'object' && item !== null &&
            'listingId' in item && typeof item.listingId === 'string' && allowed.includes(item.listingId) &&
            'title' in item && typeof item.title === 'string' &&
            'category' in item && typeof item.category === 'string' &&
            'photos' in item && typeof item.photos === 'string' &&
            'listedPrice' in item && (typeof item.listedPrice === 'string' || item.listedPrice === null) &&
            'unit' in item && (typeof item.unit === 'string' || item.unit === null) &&
            'wholesalePrice' in item && typeof item.wholesalePrice === 'string' &&
            'minimumQuantity' in item && typeof item.minimumQuantity === 'string' &&
            'packIncrement' in item && typeof item.packIncrement === 'string')
          .map((item) => ({
            listingId: item.listingId, title: item.title, category: item.category,
            description: typeof item.description === 'string' ? item.description : '',
            photos: (() => { try { const value: unknown = JSON.parse(item.photos); return Array.isArray(value) ? value.filter((photo): photo is string => typeof photo === 'string') : [] } catch { return [] } })(),
            listedPrice: item.listedPrice === null ? null : Number(item.listedPrice),
            unit: item.unit,
            wholesalePrice: Number(item.wholesalePrice),
            potentialPriceGap: item.listedPrice === null ? null : Number(item.listedPrice) - Number(item.wholesalePrice),
            minimumQuantity: Number(item.minimumQuantity),
            packIncrement: Number(item.packIncrement),
            availabilityStatus: supplierAvailabilityById.has(item.listingId)
              ? effectiveSupplierAvailability(supplierAvailabilityById.get(item.listingId)!)
              : null,
            availableQuantity: (() => {
              const live = supplierAvailabilityById.get(item.listingId)
              return live && effectiveSupplierAvailability(live) === 'IN_STOCK' && live.availableQuantity !== null
                ? Number(live.availableQuantity) : null
            })(),
            availabilityConfirmedAt: supplierAvailabilityById.get(item.listingId)?.availabilityConfirmedAt?.toISOString() ?? null,
            availabilityExpiresAt: supplierAvailabilityById.get(item.listingId)?.availabilityExpiresAt?.toISOString() ?? null,
          }))
        : []
      const answerRows = Array.isArray(application.answers)
        ? application.answers.filter((item): item is { criterionId: string; response: string } =>
            typeof item === 'object' && item !== null &&
            'criterionId' in item && typeof item.criterionId === 'string' &&
            'response' in item && typeof item.response === 'string')
        : []
      const answersById = new Map(answerRows.map((item) => [item.criterionId, item.response]))
      const preOrderRequirements = application.partnership
        ? partnershipCriteria.filter((item) => item.timing === 'BEFORE_FIRST_ORDER').map((item) => ({
            id: item.id, title: item.title, description: item.description,
            importance: item.importance, response: answersById.get(item.id) ?? '',
          }))
        : []
      const missingPreOrderRequirements = preOrderRequirements
        .filter((item) => item.importance === 'REQUIRED' && !item.response.trim())
        .map((item) => item.id)
      const authorizedProducts = application.partnership && ['ACTIVE', 'CONDITIONAL'].includes(application.partnership.status) && missingPreOrderRequirements.length === 0
        ? offeredProducts
        : []
      return {
        id: application.id, status: application.status,
        businessName: application.businessNameSnapshot,
        submittedAt: application.submittedAt, decidedAt: application.decidedAt,
        answers: answerRows,
        informationRequest: application.informationRequest,
        decisionReason: application.decisionReason,
        reapplyAt: application.reapplyAt,
        events: application.events.map((event) => ({ id: event.id, eventType: event.eventType, message: event.message, createdAt: event.createdAt })),
        supplier: {
          id: application.programme.wholesaler.id,
          name: application.programme.wholesaler.profile?.businessName?.trim() || application.programme.wholesaler.name,
          photoUrl: application.programme.wholesaler.profile?.photoUrl ?? null,
          phone: supplierContactUnlocked ? application.programme.wholesaler.profile?.phone ?? null : null,
          whatsapp: supplierContactUnlocked ? application.programme.wholesaler.profile?.whatsapp ?? null : null,
          county: application.programme.wholesaler.profile?.county ?? null,
          area: application.programme.wholesaler.profile?.area ?? null,
        },
        programme: {
          id: application.programme.id,
          title: application.programme.title,
          description: application.programme.description,
          serviceArea: application.programme.serviceArea,
          criteria: partnershipCriteria,
          openingOrderMinimum: application.partnership?.openingOrderMinimum === null || !application.partnership
            ? null : Number(application.partnership.openingOrderMinimum),
          reorderOrderMinimum: application.partnership?.reorderOrderMinimum === null || !application.partnership
            ? null : Number(application.partnership.reorderOrderMinimum),
          preOrderRequirements,
          preOrderReady: missingPreOrderRequirements.length === 0,
        },
        partnership: application.partnership ? {
          id: application.partnership.id,
          status: application.partnership.status,
          paymentMethod: application.partnership.paymentMethod,
          conditionText: application.partnership.conditionText,
          termsVersion: savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms) && 'termsVersion' in savedTerms && typeof savedTerms.termsVersion === 'string' ? savedTerms.termsVersion : null,
          proposedStatus: savedTerms && typeof savedTerms === 'object' && !Array.isArray(savedTerms) && 'approvedStatus' in savedTerms && typeof savedTerms.approvedStatus === 'string' ? savedTerms.approvedStatus : null,
          acceptedTermsAt: application.partnership.acceptedTermsAt,
          offeredProducts,
          products: authorizedProducts,
        } : null,
      }
    }) })
  })
}
