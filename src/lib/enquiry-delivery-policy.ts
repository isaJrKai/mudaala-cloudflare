export const ENQUIRY_DELIVERY_MAX_ATTEMPTS = 5

/** Exponential retry delay: 15m, 30m, then capped at 60m. */
export function enquiryDeliveryRetryAt(now: Date, attempt: number): Date | null {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= ENQUIRY_DELIVERY_MAX_ATTEMPTS) return null
  const delayMs = Math.min(60 * 60_000, 15 * 60_000 * (2 ** (attempt - 1)))
  return new Date(now.getTime() + delayMs)
}
