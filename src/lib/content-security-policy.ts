export function buildContentSecurityPolicy(
  nonce: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", 'https://telegram.org']
  if (env.NODE_ENV !== 'production') scriptSrc.push("'unsafe-eval'")

  const frameAncestors = env.FRAME_ANCESTORS ?? "'self'"
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    `frame-ancestors ${frameAncestors}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}
