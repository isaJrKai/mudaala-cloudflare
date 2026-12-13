import { z } from 'zod'
import { toScaledInteger } from './exact-decimal'
import { isQuantityAllowedForUnit } from './quantity-policy'

export const WHOLESALE_TERMS_VERSION = 'wholesale-v1.0-2026-11-21'

const wholeUGX = z.number().finite().int('Enter whole Ugandan shillings').min(0).max(100_000_000)
const quantity = z.number().finite().positive().max(1_000_000)
  .refine((value) => toScaledInteger(value, 3) !== null, 'Use no more than three decimal places')

const wholesaleCriterionSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().max(500).default(''),
  importance: z.enum(['REQUIRED', 'PREFERRED', 'ONGOING']),
  timing: z.enum(['APPLICATION', 'BEFORE_FIRST_ORDER', 'ONGOING']),
  evidenceType: z.enum(['TEXT', 'ACKNOWLEDGEMENT']).default('TEXT'),
  sortOrder: z.number().int().min(0).max(100).default(0),
})

export const wholesaleProgrammeSaveSchema = z.object({
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().max(1000).default(''),
  serviceArea: z.string().trim().max(120).nullable().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED']),
  openingOrderMinimum: wholeUGX.nullable().optional(),
  reorderOrderMinimum: wholeUGX.nullable().optional(),
  criteria: z.array(wholesaleCriterionSchema).max(20),
  products: z.array(z.object({
    listingId: z.string().trim().min(1).max(128), // Product id: public Listing or private supplier catalogue item.
    unit: z.string().trim().max(40).nullable().optional(),
    wholesalePrice: z.number().finite().int('Wholesale prices must be whole Ugandan shillings').positive().max(100_000_000),
    minimumQuantity: quantity,
    packIncrement: quantity,
  })).max(100),
}).superRefine((value, ctx) => {
  if (value.status === 'ACTIVE' && value.products.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['products'], message: 'Add at least one product before publishing.' })
  }
  value.products.forEach((product, index) => {
    // When the client omits unit, the API resolves it from the owner-scoped
    // Listing or supplier catalogue item before applying the same policy.
    if (product.unit && !isQuantityAllowedForUnit(product.minimumQuantity, product.unit)) {
      ctx.addIssue({ code: 'custom', path: ['products', index, 'minimumQuantity'], message: 'Minimum quantity must match the product unit.' })
    }
    if (product.unit && !isQuantityAllowedForUnit(product.packIncrement, product.unit)) {
      ctx.addIssue({ code: 'custom', path: ['products', index, 'packIncrement'], message: 'Pack increment must match the product unit.' })
    }
  })
})

const supplierPhotoUrlSchema = z.string().trim().min(1).max(500).refine(
  (value) => value.startsWith('/uploads/') || /^https?:\/\/\S+$/i.test(value),
  'Invalid photo link',
)

export const supplierCatalogueItemCreateSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
  category: z.string().trim().min(1).max(80),
  unit: z.string().trim().min(1).max(40),
  photos: z.array(supplierPhotoUrlSchema).max(4).default([]),
  isPublicPreview: z.boolean().default(true),
})

export const retailerApplicationSubmitSchema = z.object({
  answers: z.array(z.object({
    criterionId: z.string().trim().min(1).max(128),
    response: z.string().trim().max(1200),
  })).max(20),
})

export const retailerApplicationDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('MARK_UNDER_REVIEW'), internalNote: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('APPROVE'), internalNote: z.string().trim().max(1000).optional() }),
  z.object({
    action: z.literal('APPROVE_WITH_CONDITIONS'),
    conditionText: z.string().trim().min(6).max(600),
    allowedProductIds: z.array(z.string().trim().min(1).max(128)).min(1).max(100),
    internalNote: z.string().trim().max(1000).optional(),
  }),
  z.object({
    action: z.literal('REQUEST_INFORMATION'),
    message: z.string().trim().min(6).max(1000),
    internalNote: z.string().trim().max(1000).optional(),
  }),
  z.object({
    action: z.literal('DECLINE'),
    message: z.string().trim().min(6).max(1000),
    internalNote: z.string().trim().max(1000).optional(),
    reapplyAfterDays: z.number().int().min(0).max(365).default(0),
  }),
])

export const retailerApplicationResponseSchema = z.object({
  answers: z.array(z.object({
    criterionId: z.string().trim().min(1).max(128),
    response: z.string().trim().max(1200),
  })).max(20),
})

type CriterionRequirement = { id: string; isActive: boolean; importance: string; timing: string }
type CriterionAnswer = { criterionId: string; response: string }

export function missingRequiredAnswers(criteria: CriterionRequirement[], answers: CriterionAnswer[], timing: 'APPLICATION' | 'BEFORE_FIRST_ORDER' = 'APPLICATION'): string[] {
  const supplied = new Map(answers.map((item) => [item.criterionId, item.response.trim()]))
  return criteria
    .filter((criterion) => criterion.isActive && criterion.importance === 'REQUIRED' && criterion.timing === timing)
    .filter((criterion) => !supplied.get(criterion.id))
    .map((criterion) => criterion.id)
}
