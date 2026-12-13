import { createHash } from 'node:crypto'
import { formatScaledInteger, toScaledInteger } from './exact-decimal'

export type InitialEnquiryFingerprintInput = {
  listingId: string
  sourceTagCode?: string | null
  variantId?: string | null
  items?: Array<{ listingId: string; qty: number }>
  message: string
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

/** Fingerprint only client-authored intent, never mutable listing state or referral cookies. */
export function initialEnquiryFingerprint(input: InitialEnquiryFingerprintInput): string {
  const isBasketSubmission = Boolean(input.items?.length)
  const items = isBasketSubmission ? input.items! : [{ listingId: input.listingId, qty: 1 }]
  const canonicalItems = items.map((item) => {
    const scaled = toScaledInteger(item.qty, 3)
    if (scaled === null) throw new Error('Cannot fingerprint an invalid enquiry quantity')
    return { listingId: item.listingId, quantity: formatScaledInteger(scaled, 3) }
  })
  return digest({
    submissionKind: 'INITIAL_WEB_ENQUIRY',
    submissionShape: isBasketSubmission ? 'BASKET' : 'SINGLE_PRODUCT',
    listingId: input.listingId,
    sourceTagCode: input.sourceTagCode?.trim().toUpperCase() || null,
    variantId: input.variantId ?? null,
    items: canonicalItems,
    message: input.message.trim(),
  })
}

export function followUpEnquiryFingerprint(input: { enquiryId: string; message: string }): string {
  return digest({
    submissionKind: 'FOLLOW_UP_WEB_MESSAGE',
    enquiryId: input.enquiryId,
    message: input.message.trim(),
  })
}
