import type { IntelligenceTask, IntelligenceUsage } from './contracts'

export interface IntelligenceProviderRequest {
  task: IntelligenceTask
  contractVersion: 1
  input: unknown
  maxOutputTokens: number
  signal: AbortSignal
}

export interface IntelligenceProviderResponse {
  output: unknown
  usage?: IntelligenceUsage
}

export interface IntelligenceProvider {
  readonly id: string
  generate(request: IntelligenceProviderRequest): Promise<IntelligenceProviderResponse>
}

export interface IntelligenceGatewayPolicy {
  /** Tasks are denied unless explicitly listed here. */
  enabledTasks: readonly IntelligenceTask[]
  maxInputBytes: number
  maxOutputBytes: number
  maxOutputTokens: number
  timeoutMs: number
}

export type IntelligenceGatewayResult<T> =
  | { status: 'completed'; provider: string; output: T; usage?: IntelligenceUsage }
  | { status: 'disabled' | 'invalid_input' | 'invalid_output' | 'unavailable'; reason: string }

const encoder = new TextEncoder()

function byteLength(value: string): number {
  return encoder.encode(value).byteLength
}

/**
 * Executes one bounded, structured intelligence task.
 *
 * The caller supplies the provider and output validator. This module never
 * chooses a vendor, reads secrets, accesses the database, or executes tools.
 */
export async function executeIntelligenceTask<T>(input: {
  provider: IntelligenceProvider | null
  policy: IntelligenceGatewayPolicy
  task: IntelligenceTask
  payload: unknown
  parseOutput: (value: unknown) => T | null
}): Promise<IntelligenceGatewayResult<T>> {
  const { provider, policy, task, payload, parseOutput } = input

  if (!policy.enabledTasks.includes(task)) {
    return { status: 'disabled', reason: 'This intelligence task is not enabled.' }
  }
  if (!provider) {
    return { status: 'unavailable', reason: 'No intelligence provider is configured.' }
  }

  if (
    !Number.isSafeInteger(policy.maxInputBytes) || policy.maxInputBytes < 1 ||
    !Number.isSafeInteger(policy.maxOutputBytes) || policy.maxOutputBytes < 1 ||
    !Number.isSafeInteger(policy.maxOutputTokens) || policy.maxOutputTokens < 1 ||
    !Number.isSafeInteger(policy.timeoutMs) || policy.timeoutMs < 1
  ) {
    return { status: 'disabled', reason: 'The intelligence task policy is invalid.' }
  }

  let serializedInput: string | undefined
  try {
    serializedInput = JSON.stringify(payload)
    if (typeof serializedInput !== 'string' || byteLength(serializedInput) > policy.maxInputBytes) {
      return { status: 'invalid_input', reason: 'The task input exceeds its configured limit.' }
    }
  } catch {
    return { status: 'invalid_input', reason: 'The task input is not valid JSON data.' }
  }

  try {
    const response = await provider.generate({
      task,
      contractVersion: 1,
      input: JSON.parse(serializedInput) as unknown,
      maxOutputTokens: policy.maxOutputTokens,
      signal: AbortSignal.timeout(policy.timeoutMs),
    })
    let serializedOutput: string | undefined
    try {
      serializedOutput = JSON.stringify(response.output)
    } catch {
      return { status: 'invalid_output', reason: 'The provider returned an unreadable result.' }
    }
    if (typeof serializedOutput !== 'string' || byteLength(serializedOutput) > policy.maxOutputBytes) {
      return { status: 'invalid_output', reason: 'The provider result exceeds its configured limit.' }
    }
    const output = parseOutput(response.output)
    if (output === null) {
      return { status: 'invalid_output', reason: 'The provider result did not match the task contract.' }
    }
    return { status: 'completed', provider: provider.id, output, ...(response.usage ? { usage: response.usage } : {}) }
  } catch {
    // Provider errors may contain prompts, user data or credentials. Do not
    // forward or log them here; channel adapters return a safe fallback.
    return { status: 'unavailable', reason: 'The intelligence provider did not complete the task.' }
  }
}
