import { z } from 'zod'
import { db, withRequestDb } from '@/lib/db'
import {
  claimNextTask,
  createTask,
  settleTask,
  type OwnerVisibleTask,
  type TaskPayload,
  type TaskResult,
} from '@/lib/task-lifecycle'

export const SUPPLIER_RESTOCK_REVIEW_TASK = 'supplier_restock_review'
export const SUPPLIER_RESTOCK_REVIEW_CONTRACT_VERSION = 1

const matchSchema = z.object({
  businessProductId: z.string().trim().min(1).max(128),
  partnershipId: z.string().trim().min(1).max(128),
  supplierProductId: z.string().trim().min(1).max(128),
})

const payloadSchema = z.object({
  matches: z.array(matchSchema).min(1).max(25),
}).superRefine((value, ctx) => {
  const seen = new Set<string>()
  value.matches.forEach((item, index) => {
    const key = [item.businessProductId, item.partnershipId, item.supplierProductId].join('\u0000')
    if (seen.has(key)) {
      ctx.addIssue({ code: 'custom', path: ['matches', index], message: 'A product/partnership mapping can only appear once.' })
    }
    seen.add(key)
  })
})

export const supplierRestockReviewRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(160),
  matches: payloadSchema.shape.matches,
})

const acceptedTermsSchema = z.object({
  termsVersion: z.string().trim().min(1).max(80),
  currency: z.string().trim().length(3).default('UGX'),
  openingOrderMinimum: z.string().nullable().optional(),
  reorderOrderMinimum: z.string().nullable().optional(),
  paymentMethod: z.string().trim().min(1).max(40).optional(),
  conditionText: z.string().nullable().optional(),
  allowedProductIds: z.array(z.string()).optional(),
  allowedListingIds: z.array(z.string()).optional(),
  products: z.array(z.object({
    listingId: z.string().min(1),
    title: z.string().min(1),
    unit: z.string().nullable().optional(),
    wholesalePrice: z.string(),
    minimumQuantity: z.string(),
    packIncrement: z.string(),
  }).passthrough()),
  requirements: z.array(z.object({
    id: z.string(),
    importance: z.string(),
    timing: z.string(),
  }).passthrough()).default([]),
}).passthrough()

type Match = z.infer<typeof matchSchema>
type RecommendationStatus =
  | 'RESTOCK_RECOMMENDED'
  | 'STOCK_ADEQUATE'
  | 'INVENTORY_NOT_TRACKED'
  | 'TERMS_REQUIREMENTS_INCOMPLETE'
  | 'PARTNERSHIP_CONDITION_UNVERIFIED'
  | 'SUPPLIER_OFFER_UNAVAILABLE'
  | 'SUPPLIER_AVAILABILITY_UNCONFIRMED'
  | 'SUPPLIER_OUT_OF_STOCK'
  | 'CURRENCY_MISMATCH'
  | 'UNIT_MISMATCH'

type Recommendation = {
  businessProductId: string
  businessProductName: string
  inventoryUnit: string
  stockOnHand: string
  reorderLevel: string
  partnershipId: string
  acceptedTermsVersion: string
  acceptedTermsAt: string
  openingOrderMinimum: string | null
  reorderOrderMinimum: string | null
  paymentMethod: string
  conditionText: string | null
  supplierId: string
  supplierBusinessName: string
  supplierProductId: string
  supplierProductName: string
  supplierUnit: string | null
  supplierAvailability: string
  currency: string
  acceptedUnitPrice: string
  minimumQuantity: string
  packIncrement: string
  status: RecommendationStatus
  suggestedQuantity: string | null
  estimatedTotal: string | null
}

export class SupplierRestockScopeError extends Error {
  constructor() {
    super('One or more selected products or accepted supplier partnerships are unavailable to this business.')
    this.name = 'SupplierRestockScopeError'
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function decimalUnits(value: unknown, scale: number): bigint {
  const text = typeof value === 'string'
    ? value
    : value && typeof value === 'object' && 'toString' in value && typeof value.toString === 'function'
      ? value.toString()
      : String(value)
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new TypeError('A stored quantity or price is not a plain decimal value.')
  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > scale) throw new TypeError('A stored quantity or price exceeds its supported precision.')
  return BigInt(whole) * (BigInt(10) ** BigInt(scale)) + BigInt((fraction + '0'.repeat(scale)).slice(0, scale) || '0')
}

function fixedUnits(value: bigint, scale: number): string {
  const factor = BigInt(10) ** BigInt(scale)
  const whole = value / factor
  const fraction = (value % factor).toString().padStart(scale, '0')
  return whole.toString() + (scale > 0 ? '.' + fraction : '')
}

function ceilDiv(value: bigint, divisor: bigint): bigint {
  return (value + divisor - BigInt(1)) / divisor
}

function normalizedUnit(value: string | null | undefined): string | null {
  const unit = value?.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
  return unit || null
}

function acceptedProduct(
  terms: z.infer<typeof acceptedTermsSchema>,
  supplierProductId: string,
) {
  const allowed = terms.allowedProductIds ?? terms.allowedListingIds ?? []
  if (!allowed.includes(supplierProductId)) return null
  return terms.products.find((item) => item.listingId === supplierProductId) ?? null
}

function requiredPreOrderAnswersAreComplete(
  requirements: z.infer<typeof acceptedTermsSchema>['requirements'],
  answers: unknown,
): boolean {
  const answerRows = Array.isArray(answers) ? answers : []
  const answerMap = new Map<string, string>()
  for (const item of answerRows) {
    const row = record(item)
    if (typeof row?.criterionId === 'string' && typeof row.response === 'string') {
      answerMap.set(row.criterionId, row.response.trim())
    }
  }
  return requirements
    .filter((item) => item.importance === 'REQUIRED' && item.timing === 'BEFORE_FIRST_ORDER')
    .every((item) => Boolean(answerMap.get(item.id)))
}

/**
 * Queue a read-only restock review. The owner ID must come from the
 * authenticated server session; the payload contains explicit local-product
 * to accepted-supplier-product mappings, never an arbitrary SQL instruction.
 */
export async function createSupplierRestockReviewTask(
  authenticatedOwnerUserId: string,
  idempotencyKey: string,
  input: { matches: Match[] },
) {
  const payload = payloadSchema.parse(input)
  return createTask(authenticatedOwnerUserId, {
    taskType: SUPPLIER_RESTOCK_REVIEW_TASK,
    contractVersion: SUPPLIER_RESTOCK_REVIEW_CONTRACT_VERSION,
    idempotencyKey,
    maxAttempts: 3,
    payload: payload as TaskPayload,
  })
}

/**
 * Execute the deterministic, read-only supplier restock analysis for a claimed
 * task. Prices and order conditions come from the retailer's accepted terms
 * snapshot; current supplier programme membership/availability is rechecked.
 *
 * This function never creates an order, sends a message, or changes inventory.
 */
/**
 * Process at most one supplier-restock review. This is an internal worker
 * entrypoint only; no HTTP route, schedule or production runner is registered.
 * It settles the durable task and returns a small outcome without exposing
 * database errors or private task payloads to an external caller.
 */
export async function processNextSupplierRestockReviewTask(workerRef: string): Promise<{
  taskId: string
  status: 'succeeded' | 'failed' | 'retry_scheduled' | 'lease_lost'
  result?: TaskResult
  failureCode?: string
} | null> {
  return withRequestDb(async () => {
  const claim = await claimNextTask({
    workerRef,
    taskTypes: [SUPPLIER_RESTOCK_REVIEW_TASK],
    leaseMs: 60_000,
  })
  if (!claim) return null

  try {
    const result = await runSupplierRestockReviewTask(claim.task)
    const settled = await settleTask({
      taskId: claim.task.id,
      leaseToken: claim.leaseToken,
      workerRef,
      outcome: 'succeeded',
      result,
    })
    return settled
      ? { taskId: claim.task.id, status: 'succeeded', result }
      : { taskId: claim.task.id, status: 'lease_lost' }
  } catch (error) {
    const permanentFailure = error instanceof SupplierRestockScopeError
      || error instanceof TypeError
      || error instanceof z.ZodError
    const failureCode = error instanceof SupplierRestockScopeError
      ? 'supplier_restock_scope_denied'
      : permanentFailure
        ? 'supplier_restock_terms_invalid'
        : 'supplier_restock_transient_failure'
    const outcome = permanentFailure ? 'failed' : 'retryable_failure'
    const settled = await settleTask({
      taskId: claim.task.id,
      leaseToken: claim.leaseToken,
      workerRef,
      outcome,
      failureCode,
    })
    return settled
      ? {
          taskId: claim.task.id,
          status: permanentFailure ? 'failed' : 'retry_scheduled',
          failureCode,
        }
      : { taskId: claim.task.id, status: 'lease_lost' }
  }
  })
}

/**
 * Execute the deterministic, read-only supplier restock analysis for a claimed
 * task. The task must come from the internal lease claim path above or an
 * equivalent trusted worker adapter.
 */
export async function runSupplierRestockReviewTask(task: OwnerVisibleTask): Promise<TaskResult> {
  if (
    task.taskType !== SUPPLIER_RESTOCK_REVIEW_TASK
    || task.contractVersion !== SUPPLIER_RESTOCK_REVIEW_CONTRACT_VERSION
    || task.status !== 'running'
  ) {
    throw new TypeError('The claimed task is not a supported supplier restock review.')
  }

  const payload = payloadSchema.parse(task.payload)
  const matches = payload.matches
  const productIds = [...new Set(matches.map((item) => item.businessProductId))]
  const partnershipIds = [...new Set(matches.map((item) => item.partnershipId))]

  const [products, partnerships] = await Promise.all([
    db.businessProduct.findMany({
      where: { userId: task.ownerUserId, id: { in: productIds }, archived: false },
      select: {
        id: true,
        name: true,
        unit: true,
        currency: true,
        stockOnHand: true,
        reorderLevel: true,
        trackInventory: true,
      },
    }),
    db.wholesalePartnership.findMany({
      where: {
        id: { in: partnershipIds },
        retailerId: task.ownerUserId,
        status: { in: ['ACTIVE', 'CONDITIONAL'] },
        acceptedTermsAt: { not: null },
      },
      include: {
        programme: {
          select: {
            id: true,
            status: true,
            wholesalerId: true,
            wholesaler: {
              select: {
                name: true,
                isSeed: true,
                suspendedAt: true,
                profile: { select: { businessName: true, moderationStatus: true } },
              },
            },
            products: {
              where: { isActive: true },
              include: {
                listing: {
                  select: { id: true, userId: true, status: true, isSeed: true, expiresAt: true, availabilityStatus: true },
                },
                supplierCatalogueItem: {
                  select: { id: true, supplierId: true, isActive: true, availabilityStatus: true },
                },
              },
            },
          },
        },
        application: { select: { answers: true } },
      },
    }),
  ])

  if (products.length !== productIds.length || partnerships.length !== partnershipIds.length) {
    throw new SupplierRestockScopeError()
  }

  const productById = new Map(products.map((item) => [item.id, item]))
  const partnershipById = new Map(partnerships.map((item) => [item.id, item]))
  const now = new Date()
  const recommendations: Recommendation[] = []

  for (const match of matches) {
    const localProduct = productById.get(match.businessProductId)
    const partnership = partnershipById.get(match.partnershipId)
    if (!localProduct || !partnership) throw new SupplierRestockScopeError()

    const terms = acceptedTermsSchema.safeParse(partnership.termsSnapshot)
    if (!terms.success) throw new SupplierRestockScopeError()
    const agreedProduct = acceptedProduct(terms.data, match.supplierProductId)
    if (!agreedProduct) throw new SupplierRestockScopeError()

    const programme = partnership.programme
    const currentProgrammeProduct = programme.products.find((item) =>
      (item.listingId ?? item.supplierCatalogueItemId) === match.supplierProductId,
    )
    const source = currentProgrammeProduct?.listing ?? currentProgrammeProduct?.supplierCatalogueItem
    const sourceIsCurrent = Boolean(
      programme.status === 'ACTIVE'
      && !programme.wholesaler.isSeed
      && !programme.wholesaler.suspendedAt
      && programme.wholesaler.profile?.moderationStatus === 'ACTIVE'
      && currentProgrammeProduct
      && (
        currentProgrammeProduct.listing
          ? currentProgrammeProduct.listing.userId === programme.wholesalerId
            && currentProgrammeProduct.listing.status === 'ACTIVE'
            && !currentProgrammeProduct.listing.isSeed
            && currentProgrammeProduct.listing.expiresAt > now
          : currentProgrammeProduct.supplierCatalogueItem?.supplierId === programme.wholesalerId
            && currentProgrammeProduct.supplierCatalogueItem.isActive
      ),
    )
    const availability = source?.availabilityStatus ?? 'UNKNOWN'
    // The snapshot is the retailer's accepted price; the live programme
    // row is checked for availability only and must not rewrite agreed terms.
    const acceptedPriceCents = decimalUnits(agreedProduct.wholesalePrice, 2)
    const minimumQuantityMilli = decimalUnits(agreedProduct.minimumQuantity, 3)
    const packIncrementMilli = decimalUnits(agreedProduct.packIncrement, 3)
    if (packIncrementMilli <= BigInt(0) || minimumQuantityMilli <= BigInt(0)) {
      throw new TypeError('Accepted supplier quantities must be positive.')
    }

    const common = {
      businessProductId: localProduct.id,
      businessProductName: localProduct.name,
      inventoryUnit: localProduct.unit,
      stockOnHand: fixedUnits(decimalUnits(localProduct.stockOnHand, 3), 3),
      reorderLevel: fixedUnits(decimalUnits(localProduct.reorderLevel, 3), 3),
      partnershipId: partnership.id,
      acceptedTermsVersion: terms.data.termsVersion,
      acceptedTermsAt: partnership.acceptedTermsAt!.toISOString(),
      openingOrderMinimum: terms.data.openingOrderMinimum ?? null,
      reorderOrderMinimum: terms.data.reorderOrderMinimum ?? null,
      paymentMethod: terms.data.paymentMethod ?? 'PREPAID',
      conditionText: terms.data.conditionText ?? partnership.conditionText ?? null,
      supplierId: programme.wholesalerId,
      supplierBusinessName: programme.wholesaler.profile?.businessName?.trim() || programme.wholesaler.name,
      supplierProductId: match.supplierProductId,
      supplierProductName: agreedProduct.title,
      supplierUnit: agreedProduct.unit ?? null,
      supplierAvailability: availability,
      currency: terms.data.currency,
      acceptedUnitPrice: fixedUnits(acceptedPriceCents, 2),
      minimumQuantity: fixedUnits(minimumQuantityMilli, 3),
      packIncrement: fixedUnits(packIncrementMilli, 3),
    }

    let status: RecommendationStatus
    let suggestedQuantity: bigint | null = null
    let estimatedTotal: bigint | null = null

    if (!localProduct.trackInventory) {
      status = 'INVENTORY_NOT_TRACKED'
    } else if (partnership.status === 'CONDITIONAL') {
      status = 'PARTNERSHIP_CONDITION_UNVERIFIED'
    } else if (!requiredPreOrderAnswersAreComplete(terms.data.requirements, partnership.application.answers)) {
      status = 'TERMS_REQUIREMENTS_INCOMPLETE'
    } else if (!sourceIsCurrent) {
      status = 'SUPPLIER_OFFER_UNAVAILABLE'
    } else if (availability === 'OUT_OF_STOCK') {
      status = 'SUPPLIER_OUT_OF_STOCK'
    } else if (availability !== 'IN_STOCK' && availability !== 'AVAILABLE_ON_ORDER') {
      status = 'SUPPLIER_AVAILABILITY_UNCONFIRMED'
    } else if (localProduct.currency !== terms.data.currency) {
      status = 'CURRENCY_MISMATCH'
    } else if (!normalizedUnit(localProduct.unit) || normalizedUnit(localProduct.unit) !== normalizedUnit(agreedProduct.unit)) {
      status = 'UNIT_MISMATCH'
    } else {
      const stockMilli = decimalUnits(localProduct.stockOnHand, 3)
      const reorderLevelMilli = decimalUnits(localProduct.reorderLevel, 3)
      if (stockMilli > reorderLevelMilli) {
        status = 'STOCK_ADEQUATE'
      } else {
        const neededMilli = reorderLevelMilli + packIncrementMilli - stockMilli
        const orderBaseMilli = neededMilli > minimumQuantityMilli ? neededMilli : minimumQuantityMilli
        suggestedQuantity = ceilDiv(orderBaseMilli, packIncrementMilli) * packIncrementMilli
        estimatedTotal = (acceptedPriceCents * suggestedQuantity + BigInt(500)) / BigInt(1000)
        status = 'RESTOCK_RECOMMENDED'
      }
    }

    recommendations.push({
      ...common,
      status,
      suggestedQuantity: suggestedQuantity === null ? null : fixedUnits(suggestedQuantity, 3),
      estimatedTotal: estimatedTotal === null ? null : fixedUnits(estimatedTotal, 2),
    })
  }

  return {
    contractVersion: SUPPLIER_RESTOCK_REVIEW_CONTRACT_VERSION,
    generatedAt: new Date().toISOString(),
    orderScopeNote: 'These are per-product stock recommendations only. Accepted opening and reorder order minimums and payment conditions are included as reference terms; this review does not validate a combined basket or create an order.',
    recommendations,
  } as unknown as TaskResult
}
