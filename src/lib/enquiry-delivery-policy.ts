export const ENQUIRY_DELIVERY_MAX_ATTEMPTS = 5

/** Exponential retry delay: 15m, 30m, then capped at 60m. */
export function enquiryDeliveryRetryAt(now: Date, attempt: number): Date | null {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= ENQUIRY_DELIVERY_MAX_ATTEMPTS) return null
  const delayMs = Math.min(60 * 60_000, 15 * 60_000 * (2 ** (attempt - 1)))
  return new Date(now.getTime() + delayMs)
}

/** At most ten messages are claimed during one scheduled sweep. */
export const ENQUIRY_DELIVERY_BATCH_SIZE = 10
/** Avoid serial provider waits and avoid a burst of fifty Telegram sends. */
export const ENQUIRY_DELIVERY_CONCURRENCY = 5

/** Map a page with a fixed number of in-flight asynchronous operations. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Concurrency must be a positive integer')
  }
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workerCount = Math.min(concurrency, items.length)
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++
      if (index >= items.length) return
      results[index] = await mapper(items[index]!, index)
    }
  }))
  return results
}
