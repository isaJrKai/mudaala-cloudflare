import { describe, expect, test } from 'bun:test'
import { executeIntelligenceTask, type IntelligenceGatewayPolicy, type IntelligenceProvider } from './gateway'

const policy: IntelligenceGatewayPolicy = {
  enabledTasks: ['merchant-intake.extract'],
  maxInputBytes: 1024,
  maxOutputBytes: 1024,
  maxOutputTokens: 200,
  timeoutMs: 1000,
}

describe('provider-neutral intelligence gateway', () => {
  test('does not call a provider when the task is disabled', async () => {
    let called = false
    const provider: IntelligenceProvider = { id: 'test', async generate() { called = true; return { output: { ok: true } } } }
    const result = await executeIntelligenceTask({ provider, policy: { ...policy, enabledTasks: [] }, task: 'merchant-intake.extract', payload: {}, parseOutput: (value) => value as { ok: boolean } })
    expect(result.status).toBe('disabled')
    expect(called).toBe(false)
  })

  test('returns unavailable when no provider is configured', async () => {
    const result = await executeIntelligenceTask({ provider: null, policy, task: 'merchant-intake.extract', payload: {}, parseOutput: (value) => value as { ok: boolean } })
    expect(result.status).toBe('unavailable')
  })

  test('bounds input and validates structured output before returning it', async () => {
    const provider: IntelligenceProvider = { id: 'fixture', async generate() { return { output: { title: 'Phone' } } } }
    const valid = await executeIntelligenceTask({
      provider, policy, task: 'merchant-intake.extract', payload: { text: 'phone' },
      parseOutput: (value) => typeof value === 'object' && value !== null && 'title' in value ? value as { title: string } : null,
    })
    expect(valid.status).toBe('completed')
    const invalid = await executeIntelligenceTask({
      provider, policy, task: 'merchant-intake.extract', payload: { text: 'phone' },
      parseOutput: () => null,
    })
    expect(invalid.status).toBe('invalid_output')
    const oversized = await executeIntelligenceTask({
      provider, policy: { ...policy, maxInputBytes: 2 }, task: 'merchant-intake.extract', payload: { text: 'too large' },
      parseOutput: (value) => value as { title: string },
    })
    expect(oversized.status).toBe('invalid_input')
  })

  test('does not expose provider exceptions or provider error text', async () => {
    const provider: IntelligenceProvider = { id: 'fixture', async generate() { throw new Error('secret-bearing provider payload') } }
    const result = await executeIntelligenceTask({ provider, policy, task: 'merchant-intake.extract', payload: {}, parseOutput: (value) => value as { ok: boolean } })
    expect(result).toEqual({ status: 'unavailable', reason: 'The intelligence provider did not complete the task.' })
  })
})
