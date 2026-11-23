import { z } from 'zod'

export const WHOLESALE_TERMS_VERSION = 'wholesale-v1.0-2026-11-21'

const money = z.number().finite().min(0).max(100_000_000)
  .refine((value) => Math.round(value * 100) === value * 100, 'Use no more than two decimal places')
const quantity = z.number().finite().positive().max(1_000_000)
  .refine((value) => Math.round(value * 1000) === value * 1000, 'Use no more than three decimal places')

export const wholesaleCriterionSchema = z.object({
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
  openingOrderMinimum: money.nullable().optional(),
  reorderOrderMinimum: money.nullable().optional(),
  criteria: z.array(wholesaleCriterionSchema).max(20),
  products: z.array(z.object({
    listingId: z.string().trim().min(1).max(128), // Product id: public Listing or private supplier catalogue item.
    unit: z.string().trim().max(40).nullable().optional(),
    wholesalePrice: z.number().finite().positive().max(100_000_000)
      .refine((value) => Math.round(value * 100) === value * 100, 'Use no more than two decimal places'),
    minimumQuantity: quantity,
    packIncrement: quantity,
  })).max(100),
}).superRefine((value, ctx) => {
  if (value.status === 'ACTIVE' && value.products.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['products'], message: 'Add at least one product before publishing.' })
  }
  if (value.status === 'ACTIVE' && !value.criteria.some((item) => item.importance === 'REQUIRED')) {
    ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'Add at least one required retailer standard before publishing.' })
  }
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


export const supplierAvailabilityUpdateSchema = z.object({
  availabilityStatus: z.enum(['IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK']),
  availableQuantity: z.number().finite().positive().max(1_000_000)
    .refine((value) => Math.round(value * 1000) === value * 1000, 'Quantity must have at most three decimal places')
    .nullable().optional(),
  validHours: z.number().int().min(1).max(72).default(24),
}).superRefine((value, ctx) => {
  if (value.availabilityStatus === 'IN_STOCK' && (value.availableQuantity === null || value.availableQuantity === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['availableQuantity'], message: 'Enter the quantity currently available.' })
  }
})
