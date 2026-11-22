import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db, withRequestDb } from '@/lib/db'
import { isAuthorisedHermesRequest } from '@/lib/hermes-service-auth'
import { verifySupplierRestockCapability } from '@/lib/hermes-merchant-capability'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

const MAX_BODY_BYTES = 8 * 1024
const requestSchema = z.object({ capability: z.string().min(40).max(4096) }).strict()

type JsonRecord = Record<string, unknown>

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  })
}

async function readBodyCapped(request: Request): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel('supplier restock request too large')
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function positiveNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function nonNegativeNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function stringSet(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set()
  return new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))
}

function answerMap(value: unknown): Map<string, string> {
  if (!Array.isArray(value)) return new Map()
  const entries = value.flatMap((item) => {
    const candidate = record(item)
    const id = stringValue(candidate?.criterionId)
    const response = typeof candidate?.response === 'string' ? candidate.response.trim() : null
    return id && response ? [[id, response] as const] : []
  })
  return new Map(entries)
}


function inventoryStatus(stock: number | null, reorder: number | null): string {
  if (stock === 0) return 'ZERO_STOCK'
  if (stock === null) return 'UNKNOWN_STOCK_BALANCE'
  if (reorder === null || reorder === 0) return 'NO_REORDER_THRESHOLD_SET'
  if (stock <= reorder) return 'AT_OR_BELOW_REORDER_LEVEL'
  return 'ABOVE_REORDER_LEVEL'
}

function buildAuthorizedSupplier(application: any): { supplier: JsonRecord | null; blocked: JsonRecord | null } {
  const partnership = application.partnership
  if (!partnership || !['ACTIVE', 'CONDITIONAL'].includes(partnership.status) || !partnership.acceptedTermsAt) {
    return { supplier: null, blocked: null }
  }

  const profile = application.programme?.wholesaler?.profile
  const wholesaler = application.programme?.wholesaler
  if (!wholesaler || wholesaler.suspendedAt || !profile || profile.moderationStatus !== 'ACTIVE') {
    return { supplier: null, blocked: null }
  }

  if (!['APPROVED', 'CONDITIONAL'].includes(application.status)) {
    return { supplier: null, blocked: null }
  }

  const terms = record(partnership.termsSnapshot)
  const products = Array.isArray(terms?.products) ? terms.products : null
  const requirements = Array.isArray(terms?.requirements) ? terms.requirements : null
  if (
    !terms ||
    !products ||
    !requirements ||
    typeof terms.termsVersion !== 'string' || !terms.termsVersion ||
    !['ACTIVE', 'CONDITIONAL'].includes(String(terms.approvedStatus)) ||
    String(terms.approvedStatus) !== partnership.status
  ) {
    return {
      supplier: null,
      blocked: {
        supplier: stringValue(profile.businessName) ?? 'Supplier',
        reason: 'accepted_terms_snapshot_incomplete',
      },
    }
  }

  // Accepted product scope must come from the immutable accepted snapshot.
  // Never fall back to a live/independently mutable partnership allowlist.
  const allowedIds = stringSet(terms.allowedProductIds ?? terms.allowedListingIds)
  if (allowedIds.size === 0) {
    return {
      supplier: null,
      blocked: {
        supplier: stringValue(profile.businessName) ?? stringValue(wholesaler.name) ?? 'Supplier',
        reason: 'no_products_in_accepted_terms',
      },
    }
  }

  const answers = answerMap(application.answers)
  const missingRequired = requirements.flatMap((value: unknown) => {
    const requirement = record(value)
    if (!requirement) return ['malformed_requirement']
    if (requirement.timing !== 'BEFORE_FIRST_ORDER' || requirement.importance !== 'REQUIRED') return []
    const id = stringValue(requirement.id)
    if (!id) return ['malformed_requirement']
    return answers.has(id) ? [] : [stringValue(requirement.title) ?? id]
  })
  if (missingRequired.length > 0) {
    return {
      supplier: null,
      blocked: {
        supplier: stringValue(profile.businessName) ?? stringValue(wholesaler.name) ?? 'Supplier',
        reason: 'pre_order_requirements_incomplete',
        missing_requirements: missingRequired.slice(0, 10),
      },
    }
  }

  const authorizedProducts = products.flatMap((value: unknown) => {
    const item = record(value)
    const acceptedProductId = stringValue(item?.listingId)
    if (!item || !acceptedProductId || !allowedIds.has(acceptedProductId)) return []
    const title = stringValue(item.title)
    const category = stringValue(item.category)
    const wholesalePrice = positiveNumber(item.wholesalePrice)
    const minimumQuantity = positiveNumber(item.minimumQuantity)
    const packIncrement = positiveNumber(item.packIncrement)
    if (!title || !wholesalePrice || !minimumQuantity || !packIncrement) return []
    return [{
      name: title,
      category,
      description: stringValue(item.description),
      unit: stringValue(item.unit),
      currency: stringValue(terms.currency),
      wholesale_unit_price: wholesalePrice,
      minimum_order_quantity: minimumQuantity,
      pack_increment: packIncrement,
    }]
  })

  if (authorizedProducts.length === 0) {
    return {
      supplier: null,
      blocked: {
        supplier: stringValue(profile.businessName) ?? stringValue(wholesaler.name) ?? 'Supplier',
        reason: 'no_valid_products_in_accepted_terms',
      },
    }
  }

  const reorderOrderMinimum = terms.reorderOrderMinimum === null || terms.reorderOrderMinimum === undefined
    ? null
    : nonNegativeNumber(terms.reorderOrderMinimum)

  return {
    supplier: {
      name: stringValue(profile.businessName) ?? stringValue(wholesaler.name) ?? 'Supplier',
      county: stringValue(profile.county),
      area: stringValue(profile.area),
      programme: stringValue(terms.programmeTitle),
      currency: stringValue(terms.currency),
      reorder_order_minimum: reorderOrderMinimum,
      payment_method: stringValue(terms.paymentMethod),
      agreed_conditions: stringValue(partnership.conditionText),
      products: authorizedProducts.slice(0, 12),
      product_count: authorizedProducts.length,
      products_truncated: authorizedProducts.length > 12,
      supplier_availability: 'NOT_CONFIRMED_BY_THIS_READ',
    },
    blocked: null,
  }
}

/**
 * Read-only retailer restock context for the NousResearch Hermes Agent.
 * The user id comes exclusively from an encrypted, short-lived capability
 * minted after Mudaala authenticates the retailer session. No IDs are accepted
 * from Hermes, and this route never writes stock or commerce records.
 */
export async function POST(request: NextRequest) {
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) {
    return privateJson({ ok: false, error: 'payload_too_large' }, 413)
  }

  const rawBytes = await readBodyCapped(request)
  if (rawBytes === null) return privateJson({ ok: false, error: 'payload_too_large_or_invalid' }, 413)
  if (!await isAuthorisedHermesRequest(request, rawBytes)) {
    return privateJson({ ok: false, error: 'unauthorised_service_identity' }, 401)
  }

  let body: unknown
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBytes))
  } catch {
    return privateJson({ ok: false, error: 'invalid_request' }, 400)
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) return privateJson({ ok: false, error: 'invalid_request' }, 400)

  const capability = verifySupplierRestockCapability(parsed.data.capability)
  if (!capability) return privateJson({ ok: false, error: 'invalid_or_expired_retailer_capability' }, 401)

  return withRequestDb(async () => {
    try {
      const [applications, inventoryRows] = await Promise.all([
        db.retailerApplication.findMany({
          where: { retailerId: capability.sub },
          select: {
            status: true,
            answers: true,
            partnership: {
              select: {
                status: true,
                acceptedTermsAt: true,
                termsSnapshot: true,
                allowedProductIds: true,
                conditionText: true,
              },
            },
            programme: {
              select: {
                wholesaler: {
                  select: {
                    suspendedAt: true,
                    profile: {
                      select: {
                        businessName: true,
                        county: true,
                        area: true,
                        moderationStatus: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
          take: 100,
        }),
        db.businessProduct.findMany({
          where: { userId: capability.sub, archived: false },
          select: {
            name: true,
            unit: true,
            currency: true,
            stockOnHand: true,
            reorderLevel: true,
            trackInventory: true,
            listing: { select: { title: true, category: true } },
          },
          orderBy: { updatedAt: 'desc' },
          take: 200,
        }),
      ])

      const suppliers: JsonRecord[] = []
      const blockedSuppliers: JsonRecord[] = []
      let authorizedSupplierCount = 0
      for (const application of applications) {
        const result = buildAuthorizedSupplier(application)
        if (result.supplier) {
          authorizedSupplierCount += 1
          if (suppliers.length < 25) suppliers.push(result.supplier)
        }
        if (result.blocked && blockedSuppliers.length < 50) blockedSuppliers.push(result.blocked)
      }

      const trackedInventory = inventoryRows.flatMap((product) => {
        if (!product.trackInventory) return []
        const stockOnHand = nonNegativeNumber(product.stockOnHand.toString())
        const reorderLevel = nonNegativeNumber(product.reorderLevel.toString())
        return [{
          product: product.name,
          linked_listing_title: stringValue(product.listing?.title),
          category: stringValue(product.listing?.category),
          unit: product.unit,
          currency: product.currency,
          stock_on_hand: stockOnHand,
          reorder_level: reorderLevel,
          stock_status: inventoryStatus(stockOnHand, reorderLevel),
          data_quality: stockOnHand === null ? 'STOCK_BALANCE_UNKNOWN'
            : reorderLevel === null ? 'REORDER_THRESHOLD_UNKNOWN' : 'RECORDED',
        }]
      })

      const unknownInventoryValues = trackedInventory.filter((item) => item.data_quality !== 'RECORDED').length

      return privateJson({
        ok: true,
        generatedAt: new Date().toISOString(),
        visibility: 'retailer_authorized_partnerships_and_own_inventory',
        supplier_count: authorizedSupplierCount,
        suppliers,
        suppliers_truncated: authorizedSupplierCount > suppliers.length || applications.length === 100,
        blocked_suppliers: blockedSuppliers,
        inventory: {
          tracked_products: trackedInventory,
          tracked_product_count: trackedInventory.length,
          unknown_value_count: unknownInventoryValues,
          untracked_product_count: inventoryRows.filter((product) => !product.trackInventory).length,
          truncated: inventoryRows.length === 200,
        },
        limitations: [
          'Supplier live availability is not confirmed by this read.',
          'Exact restock quantities are unknown because no target stock level or demand forecast was supplied.',
          'A recommendation is not an order, reservation, supplier confirmation, payment or fulfilment event.',
        ],
      })
    } catch {
      return privateJson({ ok: false, error: 'supplier_restock_context_unavailable' }, 503)
    }
  })
}
