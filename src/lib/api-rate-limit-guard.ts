export interface ApiRateLimitRequest {
  pathname: string
  method: string
  ip: string
}

export interface ApiRateLimitDecision {
  status: 429 | 503
  retryAfterSeconds: number
}

export type ApiRateLimitHit = (
  key: string,
  max: number,
  windowMs: number,
) => Promise<{ ok: boolean; retryAfterSeconds: number }>

/**
 * Evaluate the proxy-wide API budgets before a request reaches its route.
 * The injected hit function keeps this policy independently testable while
 * production supplies the shared Durable Object-backed limiter.
 */
export async function evaluateApiRateLimit(
  request: ApiRateLimitRequest,
  hit: ApiRateLimitHit,
  isUnavailable: (error: unknown) => boolean,
): Promise<ApiRateLimitDecision | null> {
  if (!request.pathname.startsWith('/api/') || request.method === 'OPTIONS') return null

  try {
    const [globalVerdict, routeVerdict] = await Promise.all([
      hit(`api-global:ip:${request.ip}`, 1800, 60_000),
      hit(`api-route:ip:${request.ip}:${request.method}:${request.pathname}`, 300, 60_000),
    ])
    const denied = [globalVerdict, routeVerdict].filter((verdict) => !verdict.ok)
    if (denied.length === 0) return null

    return {
      status: 429,
      retryAfterSeconds: Math.max(1, ...denied.map((verdict) => verdict.retryAfterSeconds)),
    }
  } catch (error) {
    if (!isUnavailable(error)) throw error
    return { status: 503, retryAfterSeconds: 30 }
  }
}
