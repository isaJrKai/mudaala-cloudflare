import { z } from 'zod'
import { MVP_PROGRAMME_TERMS_VERSION } from '@/lib/mvp-policy'
import { toScaledInteger } from './exact-decimal'

const commissionMoney = z.number().finite().positive().max(100_000_000)
  .refine((value) => toScaledInteger(value, 2) !== null, 'Use no more than two decimal places')
const wholeUGX = z.number().finite().int('Product subtotal must be whole UGX').positive().max(100_000_000)
const quantity = z.number().finite().positive().max(1_000_000)
  .refine((value) => toScaledInteger(value, 3) !== null, 'Use no more than three decimal places')

export const mvpOfferCreateSchema = z.object({
  listingId: z.string().trim().min(1).max(128),
  commissionType: z.enum(['PERCENT', 'FIXED_PER_UNIT']),
  commissionValue: commissionMoney,
  applicationMode: z.enum(['OPEN', 'APPROVAL']).default('APPROVAL'),
  attributionWindowDays: z.number().int().min(1).max(30).default(14),
  termsText: z.string().trim().min(40, 'Explain the sale, return and reward payment conditions for this offer.').max(1200),
}).superRefine((value, ctx) => {
  if (value.commissionType === 'PERCENT' && value.commissionValue > 50) {
    ctx.addIssue({ code: 'custom', path: ['commissionValue'], message: 'Percentage commission cannot exceed 50%' })
  }
  if (value.commissionType === 'FIXED_PER_UNIT' && !Number.isInteger(value.commissionValue)) {
    ctx.addIssue({ code: 'custom', path: ['commissionValue'], message: 'Fixed per-item rewards must be whole Ugandan shillings.' })
  }
})

export const mvpProgrammeTermsAcceptanceSchema = z.object({
  acceptProgrammeTerms: z.literal(true),
  acceptOfferTerms: z.literal(true),
  offerTermsText: z.string().trim().min(40).max(1200),
  programmeTermsVersion: z.literal(MVP_PROGRAMME_TERMS_VERSION),
})

export const mvpOfferUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'ENDED']).optional(),
  commissionValue: commissionMoney.optional(),
  termsText: z.string().trim().min(40, 'Offer conditions must explain qualifying sales, returns and reward payment timing.').max(1200).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Choose what to update')

export const mvpConversionCreateSchema = z.object({
  referralCode: z.string().trim().min(16).max(128),
  quantity,
  productSubtotal: wholeUGX,
  enquiryId: z.string().trim().min(1).max(128).optional().nullable(),
  merchantOrderReference: z.string().trim().max(100).optional().nullable(),
  idempotencyKey: z.string().uuid(),
  confirmGenuineSale: z.literal(true),
})

export const mvpConversionUpdateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('CLEAR'), reason: z.string().trim().max(300).optional() }),
  z.object({
    action: z.literal('RECORD_PAYMENT'),
    paymentChannel: z.enum(['MOBILE_MONEY', 'CASH', 'BANK', 'OTHER']),
    paymentReference: z.string().trim().min(3).max(120),
  }),
  z.object({ action: z.literal('REVERSE'), reason: z.string().trim().min(3).max(300) }),
])

export const mvpDisputeSchema = z.object({
  reason: z.string().trim().min(10).max(600),
})

export function offerIsAvailable(offer: { status: string; startsAt: Date | null; endsAt: Date | null }, now = new Date()): boolean {
  return offer.status === 'ACTIVE' &&
    (!offer.startsAt || offer.startsAt <= now) &&
    (!offer.endsAt || offer.endsAt > now)
}
