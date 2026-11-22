// Server-only boundary: this module signs requests with a private HMAC secret.
if (typeof window !== 'undefined') {
  throw new Error('Mudaala Hermes client must only be imported from server code')
}

export interface HermesClientConfig {
  url: string
  callerId: string
  secretId: string
  secret: string
}
export interface HermesTaskBudget {
  max_steps: number
  max_seconds: number
  max_tool_calls: number
  max_model_tokens: number
}
export interface HermesTaskResponse {
  task_id: string
  status: string
  refusal_reason?: string | null
  trace_id?: string | null
}
export interface HermesTaskRecord extends HermesTaskResponse {
  task_type: string
  skill_id: string
  purpose: string
  submitted_by: string
  result?: { summary: string; confidence: number | null; reason_codes: string[]; warnings: string[]; model_tokens_used?: number } | null
  attempts: number
  created_at: number
  finished_at?: number | null
}
export type HermesCallResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; reason: 'CLIENT_DISABLED' | 'TIMEOUT' | 'NETWORK_ERROR' | 'CONTROL_PLANE_ERROR' | 'INVALID_RESPONSE' }
export interface HermesClientOptions {
  fetchImpl?: typeof fetch
  nowSeconds?: () => number
  timeoutMs?: number
}
const DEFAULT_BUDGET: HermesTaskBudget = { max_steps: 6, max_seconds: 60, max_tool_calls: 3, max_model_tokens: 256 }

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return toHex(new Uint8Array(digest))
}
async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return toHex(new Uint8Array(mac))
}
export async function signHermesRequest(
  config: HermesClientConfig,
  parts: { method: 'GET' | 'POST'; path: string; timestamp: string; body: string; nonce: string },
): Promise<Record<string, string>> {
  const bodyHash = await sha256Hex(parts.body)
  const canonical = [config.callerId, config.secretId, parts.method, parts.path, parts.timestamp, parts.nonce, bodyHash].join('\n')
  return {
    'content-type': 'application/json',
    'x-hermes-caller': config.callerId,
    'x-hermes-secret-id': config.secretId,
    'x-hermes-timestamp': parts.timestamp,
    'x-hermes-nonce': parts.nonce,
    'x-hermes-signature': await hmacSha256Hex(config.secret, canonical),
    'x-hermes-trace-id': 'hm-' + crypto.randomUUID(),
  }
}
export function hermesConfigFromEnv(env: Record<string, string | undefined>): HermesClientConfig | null {
  if (env.HERMES_CONTROL_PLANE_ENABLED?.trim().toLowerCase() !== 'true') return null
  const url = env.HERMES_CONTROL_PLANE_URL?.trim()
  const callerId = env.HERMES_CONTROL_PLANE_CALLER_ID?.trim()
  const secretId = env.HERMES_CONTROL_PLANE_SECRET_ID?.trim()
  const secret = env.HERMES_CONTROL_PLANE_SECRET?.trim()
  if (!url || !callerId || !secretId || !secret) return null
  try {
    const parsed = new URL(url)
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === 'mudaala-hermes-control'
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) return null
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null
  } catch {
    return null
  }
  return { url: url.replace(/\/$/, ''), callerId, secretId, secret }
}

/** Server-only Mudaala → Hermes task client. Safe failure keeps commerce independent. */
export function createHermesClient(config: HermesClientConfig | null, options: HermesClientOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000))
  const timeoutMs = options.timeoutMs ?? 5_000

  async function call<T>(method: 'GET' | 'POST', path: string, bodyText: string): Promise<HermesCallResult<T>> {
    if (config === null) return { ok: false, reason: 'CLIENT_DISABLED' }
    const timestamp = String(nowSeconds())
    const nonce = 'hm-' + crypto.randomUUID()
    const headers = await signHermesRequest(config, { method, path, timestamp, body: bodyText, nonce })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(config.url + path, {
        method,
        headers,
        body: method === 'POST' ? bodyText : undefined,
        cache: 'no-store',
        redirect: 'error',
        credentials: 'omit',
        signal: controller.signal,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) return { ok: false, reason: 'CONTROL_PLANE_ERROR' }
      if (data === null || typeof data !== 'object') return { ok: false, reason: 'INVALID_RESPONSE' }
      return { ok: true, status: response.status, data: data as T }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return { ok: false, reason: 'TIMEOUT' }
      return { ok: false, reason: 'NETWORK_ERROR' }
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    isConfigured: () => config !== null,
    submitPlatformOperation(
      request: string,
      opts: { context?: Record<string, unknown>; idempotencyKey?: string; budget?: Partial<HermesTaskBudget> } = {},
    ): Promise<HermesCallResult<HermesTaskResponse>> {
      const trimmed = request.trim()
      if (!trimmed || trimmed.length > 2000) return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      const idempotencyKey = opts.idempotencyKey ?? ('hm-' + crypto.randomUUID())
      if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      }
      const body = {
        schema_version: '1.0',
        task_type: 'RUN_PLATFORM_OPERATION',
        skill_id: 'msk-010',
        purpose: 'PLATFORM_OPERATIONS',
        payload: { request: trimmed, ...(opts.context ? { context: opts.context } : {}) },
        idempotency_key: idempotencyKey,
        budget: { ...DEFAULT_BUDGET, ...opts.budget },
      }
      return call('POST', '/v1/tasks', JSON.stringify(body))
    },
    submitMerchantPerformanceOperation(
      request: string,
      opts: { capability: string; periodDays: 7 | 28 | 90; idempotencyKey?: string },
    ): Promise<HermesCallResult<HermesTaskResponse>> {
      const trimmed = request.trim()
      if (!trimmed || trimmed.length > 2000 || opts.capability.length < 40 || opts.capability.length > 4096) {
        return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      }
      const idempotencyKey = opts.idempotencyKey ?? ('hm-merchant-' + crypto.randomUUID())
      if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      }
      const body = {
        schema_version: '1.0',
        task_type: 'RUN_MERCHANT_PERFORMANCE_ANALYSIS',
        skill_id: 'msk-011',
        purpose: 'MERCHANT_PERFORMANCE',
        payload: {
          request: trimmed,
          context: {
            merchant_capability: opts.capability,
            period_days: opts.periodDays,
          },
        },
        idempotency_key: idempotencyKey,
        budget: { max_steps: 6, max_seconds: 120, max_tool_calls: 2, max_model_tokens: 512 },
      }
      return call('POST', '/v1/tasks', JSON.stringify(body))
    },
    submitSupplierRestockOperation(
      request: string,
      opts: { capability: string; idempotencyKey?: string },
    ): Promise<HermesCallResult<HermesTaskResponse>> {
      const trimmed = request.trim()
      if (!trimmed || trimmed.length > 2000 || opts.capability.length < 40 || opts.capability.length > 4096) {
        return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      }
      const idempotencyKey = opts.idempotencyKey ?? ('hm-restock-' + crypto.randomUUID())
      if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      }
      const body = {
        schema_version: '1.0',
        task_type: 'RUN_SUPPLIER_RESTOCK_ANALYSIS',
        skill_id: 'msk-012',
        purpose: 'SUPPLIER_RESTOCK',
        payload: {
          request: trimmed,
          context: { supplier_restock_capability: opts.capability },
        },
        idempotency_key: idempotencyKey,
        budget: { max_steps: 8, max_seconds: 120, max_tool_calls: 2, max_model_tokens: 768 },
      }
      return call('POST', '/v1/tasks', JSON.stringify(body))
    },
    readTask(taskId: string): Promise<HermesCallResult<HermesTaskRecord>> {
      if (!/^task-[0-9a-f]{16}$/.test(taskId)) return Promise.resolve({ ok: false, reason: 'INVALID_RESPONSE' })
      return call('GET', '/v1/tasks/' + taskId, '')
    },
  }
}
export function hermesClientFromEnvironment(options: HermesClientOptions = {}) {
  return createHermesClient(hermesConfigFromEnv(process.env), options)
}
