import { describe, expect, it } from 'bun:test'
import { scheduledJobPaths } from './scheduled-job-policy'

describe('Cloudflare scheduled job routing', () => {
  it('runs enquiry retries on ordinary 15-minute invocations', () => {
    const paths = scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T11:45:00.000Z') })
    expect(paths).toContain('/api/cron/delivery-retries')
    expect(paths).not.toContain('/api/cron/sweep')
  })
  it('runs daily maintenance at 03:00 UTC alongside retries', () => {
    const paths = scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T03:00:00.000Z') })
    expect(paths).toContain('/api/cron/delivery-retries')
    expect(paths).toContain('/api/cron/sweep')
  })
  it('does not run the daily sweep at 03:15 UTC', () => {
    expect(scheduledJobPaths({ scheduledTime: Date.parse('2026-12-26T03:15:00.000Z') })).not.toContain('/api/cron/sweep')
  })
})
