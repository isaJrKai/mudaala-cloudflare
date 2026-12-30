// Mudaala validation schemas; marketplace content rules live here.
// Mudaala - shared validation schemas (zod).
// Used by BOTH the API routes (integrity boundary) and the forms (usability).
// Never duplicate these rules elsewhere.

import { z } from 'zod'
import { findTaxonomyNode, isValidTaxonomyAttributes, taxonomyAncestors } from './product-taxonomy'
import { CATEGORY_KEYS, LISTING_TYPES, COUNTRY_KEYS, CURRENCY_KEYS, ALLOWED_STATUS_TRANSITIONS, REPORT_REASONS, type ListingStatus } from './constants'
import { toScaledInteger } from './exact-decimal'
import { isQuantityAllowedForUnit } from './quantity-policy'

// Uganda phone normalization. Accepted inputs: 07XX XXX XXX, 7XXXXXXXX,
// +2567XXXXXXXX, 2567XXXXXXXX...
// Normalized to E.164: +2567XXXXXXXX (mobiles 7XXXXXXXX, fixed 3XXXXXXXX).
export type CountryKey = 'UG'

const DIAL_CODES: Record<CountryKey, string> = { UG: '256' }
const LOCAL_PATTERNS: Record<CountryKey, RegExp> = {
  UG: /^[37]\d{8}$/,
}

function normalizeFor(raw: string, country: CountryKey): string | null {
  const digits = raw.replace(/[\s\-()]/g, '')
  const dial = DIAL_CODES[country]
  let local = ''
  if (digits.startsWith(`+${dial}`)) local = digits.slice(1 + dial.length)
  else if (digits.startsWith(dial)) local = digits.slice(dial.length)
  else if (digits.startsWith('0')) local = digits.slice(1)
  else if (/^\d{8,9}$/.test(digits)) local = digits
  else return null
  if (!LOCAL_PATTERNS[country].test(local)) return null
  return `+${dial}${local}`
}

/** Normalize a Ugandan phone number (register, listing contact fields). */
export function normalizePhone(raw: string, country: CountryKey = 'UG'): string | null {
  return normalizeFor(raw, country)
}

/** A raw number may arrive in any dial format - produce the normalized
 *  candidate(s). Kept plural on purpose: if another market is ever added,
 *  login should not need rewriting. */
export function phoneCandidates(raw: string): string[] {
  const out = new Set<string>()
  for (const c of ['UG'] as CountryKey[]) {
    const n = normalizeFor(raw, c)
    if (n) out.add(n)
  }
  return [...out]
}

export function countryPhoneMessage(country: CountryKey): string {
  return 'Enter a valid Ugandan phone number (e.g. 0772 345 678)'
}

// Shared untransformed phone string for schemas that carry an explicit country
// (register / listings) - the route normalizes after parsing so the error can
// name the right country.
const MARKETPLACE_EMOJI_PATTERN = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|[#*0-9]\uFE0F?\u20E3/u

export function containsMarketplaceEmoji(value: string): boolean {
  return MARKETPLACE_EMOJI_PATTERN.test(value) || [...value].some((character) => { const point = character.codePointAt(0) ?? 0; return point >= 127462 && point <= 127487 })
}

const rawPhone = z.string().trim().min(1, 'Phone number is required').max(20, 'Phone number is too long')

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  phone: rawPhone,
  country: z.enum(COUNTRY_KEYS as [string, ...string[]]).default('UG'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100, 'Password is too long'),
  // Task 4 - the 18+ / Terms / Privacy confirmation. Optional in the SCHEMA
  // (so the route can answer with one friendly message for both missing and
  // false), but REQUIRED by the route: registration is refused without it.
  acceptTerms: z.boolean().optional(),
})
// Google registration has no password field: Google proves the external
// identity, then the user supplies the Mudaala-required name and phone.
export const googleRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  phone: rawPhone,
  // Like ordinary registration, acceptance is enforced by the route so older
  // or modified clients cannot create an account without the legal confirmation.
  acceptTerms: z.boolean().optional(),
})

export const loginSchema = z.object({
  phone: rawPhone,
  password: z.string().min(1, 'Password is required'),
})

// ---- The one password rulebook (register AND reset share it) ----
// Why a function and not schema refinements: the "not your phone number" rule
// needs the NORMALIZED phone, and normalization happens after the raw body is
// parsed. Both routes call passwordProblem() with the normalized phone.
const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  '11111111',
  '00000000',
  'iloveyou',
  'letmein1',
  'admin1234',
])

/** Returns the friendly problem with the password, or null when it is fine. */
export function passwordProblem(password: string, phone?: string | null): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters'
  if (password.length > 100) return 'Password is too long'
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return 'That password is too easy to guess. Please choose a different one'
  }
  if (phone) {
    // Every everyday form of the number is off-limits: +2567…, 07… and the
    // bare local digits - people really do type their own number as a password.
    const local = phone.replace(/^\+\d{3}/, '')
    if (password === phone || password === `0${local}` || password === local) {
      return 'Your password cannot be your phone number'
    }
  }
  return null
}

// ---- Forgot / reset password ----

export const forgotPasswordSchema = z.object({
  phone: rawPhone,
})

export const resetPasswordSchema = z.object({
  phone: rawPhone,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from the SMS'),
  newPassword: z.string().min(1, 'Choose a new password'),
})

const priceSchema = z
  .number({ message: 'Price must be a number' })
  .int('Enter a whole amount in Ugandan shillings')
  .min(0, 'Price cannot be negative')
  .max(100_000_000, 'Price is too large')

// Photo URLs - the upload API returns /uploads/<file>; external https URLs are
// allowed so sellers can paste a link instead of uploading. The API route
// sanitizes entries again (never trust the client array shape).
const photoUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500, 'Photo link is too long')
  .refine((v) => v.startsWith('/uploads/') || /^https:\/\/\S+$/i.test(v) || /^http:\/\/\S+$/i.test(v), {
    message: 'Invalid photo link',
  })

export const listingVariantInputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  options: z.record(z.string().trim().min(1, 'Enter an option name').max(60), z.string().trim().min(1, 'Enter an option value').max(80))
    .refine((value) => Object.keys(value).length > 0)
    .superRefine((value, ctx) => {
      const keys = Object.keys(value).map((key) => key.trim().toLowerCase())
      if (new Set(keys).size !== keys.length) {
        ctx.addIssue({ code: 'custom', message: 'Use each option detail name only once.' })
      }
    }),
  sku: z.string().trim().min(1).max(64).nullable().optional(),
  price: z.number().int('Enter a whole amount in Ugandan shillings').min(1).max(100_000_000).nullable().optional(),
  stockQuantity: z.number().finite().min(0).nullable().optional()
    .refine((value) => value == null || toScaledInteger(value, 3) !== null, 'Stock quantity must have at most three decimal places'),
  trackInventory: z.boolean().default(false),
  availabilityStatus: z.enum(['UNKNOWN', 'IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK']).default('UNKNOWN'),
  photos: z.array(z.string().trim().min(1).max(2048)).max(8).default([]),
}).superRefine((value, ctx) => {
  if (value.trackInventory && value.stockQuantity == null) {
    ctx.addIssue({ code: 'custom', path: ['stockQuantity'], message: 'Enter a stock quantity when inventory tracking is enabled.' })
  }
})

export const listingVariantsSchema = z.array(listingVariantInputSchema).max(100)

const quantitySchema = z
  .number({ message: 'Quantity must be a number' })
  .min(0.001, 'Quantity must be greater than zero')
  .max(10_000_000, 'Quantity is too large')
  .refine((value) => toScaledInteger(value, 3) !== null, 'Quantity must have at most three decimal places')

const unitSchema = z.string().trim().min(1, 'Enter a unit name').max(20, 'Unit names must be 20 characters or fewer')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} .\/-]*$/u, 'Use letters, numbers, spaces or hyphens for the unit name')

// Base object schema (no refinements) so .partial()/.omit() remain available.
// NOTE: country/currency are deliberately OPTIONAL without defaults - in zod 4
// a .default() survives .partial() and would silently inject 'UG'/'UGX' into
// every PATCH. Servers derive the country from the user/listing instead.
const listingBaseSchema = z.object({
  type: z.enum(LISTING_TYPES, { message: 'Choose OFFER or REQUEST' }),
  title: z.string().trim().min(4, 'Title must be at least 4 characters').max(120, 'Title must be 120 characters or fewer').refine((value) => !containsMarketplaceEmoji(value), 'Remove emojis from the product title so buyers can find it easily.'),
  description: z.string().trim().min(20, 'Describe what you offer or need (at least 20 characters)').max(2000, 'Description must be 2000 characters or fewer').refine((value) => !containsMarketplaceEmoji(value), 'Please remove emojis from the description and keep the product details in words.'),
  category: z.enum(CATEGORY_KEYS as [string, ...string[]], { message: 'Choose a category' }),
  taxonomyId: z.string().trim().min(1).max(80).nullable().optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  model: z.string().trim().max(100).nullable().optional(),
  attributes: z.record(z.string().max(60), z.union([z.string().max(120), z.number().finite(), z.boolean()])).optional(),
  price: priceSchema.nullable(),
  // Optional "was" price for discounts. Only meaningful alongside a current
  // price - the create schema and the PATCH handler enforce that pairing.
  compareAtPrice: priceSchema.nullable().optional(),
  currency: z.enum(CURRENCY_KEYS as [string, ...string[]]).optional(),
  priceNegotiable: z.boolean().optional(),
  availabilityStatus: z.enum(['UNKNOWN', 'IN_STOCK', 'AVAILABLE_ON_ORDER', 'OUT_OF_STOCK']).optional(),
  collectionAvailable: z.boolean().optional(),
  sellerDeliveryAvailable: z.boolean().optional(),
  deliveryNotes: z.string().trim().max(500).nullable().optional(),
  unit: unitSchema.nullable(),
  quantity: quantitySchema.nullable(),
  country: z.enum(COUNTRY_KEYS as [string, ...string[]]).optional(),
  county: z.string().trim().min(1, 'Choose your district or region').max(30).optional(),
  area: z.string().trim().max(80, 'Area must be 80 characters or fewer').nullable().optional(),
  contactPhone: rawPhone,
  contactWhatsapp: rawPhone.nullable(),
  photos: z.array(z.string().trim().max(500)).max(4).optional(),
  photoMetadata: z.array(z.object({
    url: z.string().trim().max(500),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    dominantColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })).max(4).optional(),
})

export function listingNeedsUnit(category: string, price: number | null | undefined): boolean {
  return category !== 'services' && price !== null && price !== undefined
}

export const listingCreateSchema = listingBaseSchema
  .extend({ priceNegotiable: z.boolean().default(false) })
  .refine((v) => !v.taxonomyId || (findTaxonomyNode(v.taxonomyId) !== undefined && taxonomyAncestors(v.taxonomyId)[0]?.id === v.category), {
    message: 'Choose a product type within the selected category',
    path: ['taxonomyId'],
  })
  .refine((v) => !v.taxonomyId || isValidTaxonomyAttributes(v.taxonomyId, v.attributes), {
    message: 'Remove attributes that do not belong to this product type',
    path: ['attributes'],
  })
  .refine((v) => v.price !== null || v.priceNegotiable || v.type === 'REQUEST', {
    message: 'Enter a price or mark it as negotiable',
    path: ['price'],
  })
  .refine((v) => !listingNeedsUnit(v.category, v.price) || v.unit !== null, {
    message: 'Choose the unit the price refers to',
    path: ['unit'],
  })
  .refine((v) => v.compareAtPrice == null || v.price !== null, {
    message: 'Add the current price first. The old price only shows as a discount next to it',
    path: ['compareAtPrice'],
  })
  .refine((v) => v.compareAtPrice == null || v.price == null || v.compareAtPrice > v.price, {
    message: 'The old price must be higher than the current price',
    path: ['compareAtPrice'],
  })
  .refine((v) => (v.type === 'OFFER' && v.category !== 'services') || v.compareAtPrice == null, {
    message: 'Old-price discounts are only available for product offers',
    path: ['compareAtPrice'],
  })
  .superRefine((value, ctx) => {
    if (value.quantity !== null && !isQuantityAllowedForUnit(value.quantity, value.unit)) {
      ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Use a whole quantity for ' + value.unit + ' products.' })
    }
  })

// Edits: same fields minus type (type is fixed at publish time).
// Cross-field price/unit rules are enforced by the PATCH handler against the
// merged record (partial payloads cannot be validated in isolation).
export const listingUpdateSchema = listingBaseSchema
  .omit({ type: true })
  .partial()
  .extend({ variants: listingVariantsSchema.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' })
  .superRefine((value, ctx) => {
    if (value.quantity !== undefined && value.quantity !== null && value.unit !== undefined && !isQuantityAllowedForUnit(value.quantity, value.unit)) {
      ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Use a whole quantity for ' + value.unit + ' products.' })
    }
  })

export const listingStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'FULFILLED', 'ARCHIVED', 'EXPIRED'] as const),
})

export function isTransitionAllowed(from: string, to: string): boolean {
  const allowed = ALLOWED_STATUS_TRANSITIONS[from as ListingStatus]
  return Array.isArray(allowed) && allowed.includes(to as ListingStatus)
}

// Saved-search / browse filter query.
export const listingQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  type: z.enum(LISTING_TYPES).optional(),
  category: z.string().trim().max(40).optional(),
  county: z.string().trim().max(30).optional(),
  // Private buyer location hints are ranking context only; they never filter results or persist in saved searches.
  rankArea: z.string().trim().max(80).optional(),
  rankCounty: z.string().trim().max(30).optional(),
  minPrice: z.number().min(0).max(100_000_000).optional(),
  maxPrice: z.number().min(0).max(100_000_000).optional(),
  unit: unitSchema.nullable().optional(),
  sort: z.enum(['discovery', 'newest', 'price_asc', 'price_desc', 'nearest']).optional(),
  // Buyer's position for sort=nearest ("Near me"). Never persisted - it only
  // shapes the ordering of one response.
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  page: z.number().int().min(1).max(1000).default(1).optional(),
  pageSize: z.number().int().min(1).max(50).default(20).optional(),
})

// Seller sharing their shop's spot. Both keys travel together: two numbers to
// save, two nulls to remove. The API rounds to ~100 m before storing.
export const profileLocationSchema = z
  .object({
    lat: z.number().min(-90).max(90).nullable(),
    lng: z.number().min(-180).max(180).nullable(),
  })
  .refine((d) => (d.lat === null) === (d.lng === null), {
    message: 'Send both coordinates, or both null to remove',
    path: ['lat'],
  })

export type ListingQuery = z.infer<typeof listingQuerySchema>

export const savedSearchCreateSchema = z.object({
  name: z.string().trim().min(1, 'Give the search a name').max(60, 'Name must be 60 characters or fewer'),
  query: listingQuerySchema.omit({ page: true, pageSize: true, sort: true }),
})

// The mobile-money merchant identity a seller can attach to their shop.
// Self-reported, honestly labeled in the UI ("entered by the shop") - the
// telco's confirmation screen is the real name check. The code must be the
// digits-only identifier the network gave them (3 to 15 digits covers MoMo
// Pay and Airtel merchant codes; no letters, no plus signs - those are
// phone numbers, not codes). The two fields stand or fall together: a code
// without a network (or the reverse) would render a pay sheet that cannot
// say which dial string it belongs to. momoMerchantName is the name the
// code brings on the telco's confirmation screen - the seller states it so
// buyers compare screen to sheet instead of guessing against the shop name.
export const MOMO_NETWORKS = ['MTN', 'AIRTEL'] as const
const momoMerchantCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{3,15}$/, 'A merchant code is 3 to 15 digits, with no letters')
  .nullable()

const momoMerchantNameSchema = z
  .string()
  .trim()
  .min(2, 'Write the name exactly as it shows on the confirmation screen')
  .max(60, 'The name must be 60 characters or fewer')
  .nullable()

export const businessProfileSchema = z
  .object({
    businessName: z.string().trim().min(2, 'Business name must be at least 2 characters').max(80, 'Business name is too long').refine((value) => !containsMarketplaceEmoji(value), 'Remove emojis from your shop name. Use your business name as you want customers to find it.'),
    photoUrl: photoUrlSchema.nullable(),
    coverPhotoUrl: photoUrlSchema.nullable().optional(),
    websiteUrl: z.string().trim().max(2048, 'Website URL is too long').url('Enter a valid website URL').refine((value) => { try { return new URL(value).protocol === 'https:' } catch { return false } }, 'Website URL must start with https://').nullable().optional(),
    category: z.enum(CATEGORY_KEYS as [string, ...string[]]).nullable(),
    description: z.string().trim().max(500, 'Description must be 500 characters or fewer').nullable(),
    county: z.string().trim().min(1, 'Choose your district or region').max(30).nullable(),
    area: z.string().trim().max(80, 'Area must be 80 characters or fewer').nullable(),
    phone: rawPhone,
    whatsapp: rawPhone.nullable(),
    hours: z.string().trim().max(120, 'Opening hours must be 120 characters or fewer').nullable(),
    // .nullish() so older form payloads that predate the pay sheet (and the
    // suite's earlier profile PUTs) keep passing unchanged.
    momoMerchantCode: momoMerchantCodeSchema.nullish(),
    momoNetwork: z.enum(MOMO_NETWORKS, { message: 'Choose your network' }).nullish(),
    momoMerchantName: momoMerchantNameSchema.nullish(),
  })
  .refine((d) => Boolean(d.momoMerchantCode) === Boolean(d.momoNetwork), {
    message: 'Choose your network when you add a merchant code',
    path: ['momoNetwork'],
  })
  .refine((d) => !d.momoMerchantName || Boolean(d.momoMerchantCode), {
    message: 'The name the code brings goes together with a merchant code',
    path: ['momoMerchantName'],
  })

// PostgreSQL deployment connection (Settings → Advanced Settings).
export const postgresConfigSchema = z.object({
  connectionString: z.string().trim().max(500).optional().nullable(),
  host: z.string().trim().max(200).optional().nullable(),
  port: z.number().int().min(1).max(65535).optional().nullable(),
  database: z.string().trim().max(100).optional().nullable(),
  user: z.string().trim().max(100).optional().nullable(),
  password: z.string().max(200).optional().nullable(),
  sslMode: z.enum(['disable', 'prefer', 'require']).default('prefer'),
})

export type PostgresConfig = z.infer<typeof postgresConfigSchema>

// ---- Reports & moderation ----

export const reportCreateSchema = z.object({
  targetType: z.enum(['LISTING', 'SHOP'], { message: 'Choose what you are reporting' }),
  targetId: z.string().trim().min(1).max(64),
  reason: z.enum(REPORT_REASONS, { message: 'Choose a reason for the report' }),
  details: z
    .string()
    .trim()
    .max(500, 'Please keep the details under 500 characters')
    .optional()
    .nullable(),
})

export const reportActionSchema = z.object({
  action: z.enum(['HIDE', 'RESTORE', 'DISMISS', 'CONFIRM_VIOLATION', 'REVERSE_VIOLATION'], { message: 'Choose an action' }),
  policyCategory: z.enum(REPORT_REASONS).optional(),
  reason: z.string().trim().min(10).max(500).optional(),
}).refine((value) => value.action !== 'CONFIRM_VIOLATION' || value.policyCategory !== undefined, {
  message: 'Choose the policy category confirmed by moderation',
  path: ['policyCategory'],
}).refine((value) => !['HIDE', 'RESTORE'].includes(value.action) || Boolean(value.reason && value.reason.length >= 10), {
  message: 'Provide a moderation reason of at least 10 characters',
  path: ['reason'],
})

export const feedbackCreateSchema = z.object({
  category: z.enum(['BUG', 'PERFORMANCE', 'COMPLAINT', 'IDEA', 'OTHER'], { message: 'Choose a feedback category' }),
  title: z.string().trim().min(4, 'Add a short summary (at least 4 characters)').max(120, 'Keep the summary under 120 characters'),
  description: z.string().trim().min(20, 'Please describe what happened in at least 20 characters').max(3000, 'Keep the description under 3000 characters'),
  pagePath: z.string().trim().max(300).regex(/^\/(?!\/)[^\r\n]*$/, 'Invalid page path').optional().nullable(),
  contact: z.string().trim().max(120, 'Contact details are too long').optional().nullable(),
})

export const feedbackAdminUpdateSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).optional(),
  adminNotes: z.string().trim().max(3000, 'Admin notes must be under 3000 characters').optional().nullable(),
  appealDecision: z.enum(['UPHELD', 'REVERSED']).optional(),
  appealDecisionReason: z.string().trim().min(10).max(500).optional(),
}).refine((value) => value.appealDecision === undefined || Boolean(value.appealDecisionReason && value.appealDecisionReason.length >= 10), {
  message: 'Provide a decision reason of at least 10 characters',
  path: ['appealDecisionReason'],
}).refine((value) => value.status !== undefined || value.priority !== undefined || value.adminNotes !== undefined || value.appealDecision !== undefined, {
  message: 'Provide at least one feedback update',
})
export const adminReportsQuerySchema = z.object({
  status: z.enum(['OPEN', 'ACTIONED', 'DISMISSED', 'ALL']).default('OPEN'),
})


// Deleting the account is the one action that cannot be undone, so the
// password rides on the request itself - a stolen open tab alone is not enough.
export const accountDeleteSchema = z.object({
  password: z.string().min(1, 'Type your password to confirm'),
})

// Turn a ZodError into { field: message } for API error payloads.
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_'
    if (!out[key]) out[key] = issue.message
  }
  return out
}


// Admin account lifecycle actions always require a documented reason.
export const adminAccountRestrictionSchema = z.object({
  action: z.enum(['SUSPEND', 'REINSTATE']),
  reason: z.string().trim().min(10, 'Provide a reason of at least 10 characters').max(500, 'Keep the reason under 500 characters'),
})


export const adminShopModerationSchema = z.object({
  action: z.enum(['HIDE', 'RESTORE']),
  reason: z.string().trim().min(10, 'Provide a reason of at least 10 characters').max(500, 'Keep the reason under 500 characters'),
})
