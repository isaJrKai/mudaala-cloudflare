/**
 * Produce bounded, non-sensitive metadata for server error logs.
 *
 * Error messages and stacks can contain SQL, request values, connection
 * strings, storage URLs, or provider responses. Keep those details out of
 * routine application logs; retain only a normalised class and a recognised
 * machine-readable code for operational grouping.
 */
export function safeErrorLogMetadata(error: unknown): { name: string; code?: string } {
  if (!(error instanceof Error)) return { name: 'UnknownError' }

  const name = /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name) ? error.name : 'Error'
  const candidate = (error as Error & { code?: unknown }).code
  const code =
    typeof candidate === 'string' && (/^P\\d{4}$/.test(candidate) || /^[0-9A-Z]{5}$/.test(candidate))
      ? candidate
      : undefined

  return code ? { name, code } : { name }
}
