export type ScheduledJobEvent = { scheduledTime: number }

/** Deliveries run first every 15 minutes; slow maintenance remains daily. */
export function scheduledJobPaths(event: ScheduledJobEvent): string[] {
  const paths = [
    '/api/cron/delivery-retries',
    '/api/cron/push-retries',
    '/api/cron/growth-coach',
    '/api/cron/supplier-restock-reviews',
  ]
  const scheduledAt = new Date(event.scheduledTime)
  if (scheduledAt.getUTCHours() === 3 && scheduledAt.getUTCMinutes() === 0) {
    paths.push('/api/cron/sweep')
  }
  return paths
}

/**
 * Run every scheduled task even when one fails. Surface a final failure so
 * Workers logs and alerting retain the invocation failure signal.
 */
export async function runScheduledJobPaths(
  paths: readonly string[],
  run: (path: string) => Promise<void>,
  onFailure: (path: string, error: unknown) => void,
): Promise<void> {
  const failed: string[] = []
  for (const path of paths) {
    try {
      await run(path)
    } catch (error) {
      failed.push(path)
      onFailure(path, error)
    }
  }
  if (failed.length) throw new Error('Scheduled jobs failed: ' + failed.join(', '))
}
