import { describe, expect, it } from 'bun:test'
import { runScheduledJobPaths, scheduledJobPaths } from './scheduled-job-policy'

describe('Cloudflare scheduled job routing', () => {
  it('runs both delivery retry queues before Growth Coach on ordinary 15-minute invocations', () => {
    const paths = scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T11:45:00.000Z') })
    expect(paths.slice(0, 2)).toEqual(['/api/cron/delivery-retries', '/api/cron/push-retries'])
    expect(paths).not.toContain('/api/cron/sweep')
  })
  it('keeps daily maintenance at exactly 03:00 UTC', () => {
    const paths = scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T03:00:00.000Z') })
    expect(paths).toContain('/api/cron/delivery-retries')
    expect(paths).toContain('/api/cron/push-retries')
    expect(paths).toContain('/api/cron/sweep')
  })
  it('does not run the daily sweep at 03:15 UTC', () => {
    expect(scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T03:15:00.000Z') })).not.toContain('/api/cron/sweep')
  })
  it('continues running later tasks after an earlier endpoint fails and reports the failure', async () => {
    const called: string[] = []
    const failed: string[] = []
    await expect(runScheduledJobPaths(
      ['/fail', '/still-run'],
      async (path) => { called.push(path); if (path === '/fail') throw new Error('test failure') },
      (path) => { failed.push(path) },
    )).rejects.toThrow('Scheduled jobs failed: /fail')
    expect(called).toEqual(['/fail', '/still-run'])
    expect(failed).toEqual(['/fail'])
  })
})
