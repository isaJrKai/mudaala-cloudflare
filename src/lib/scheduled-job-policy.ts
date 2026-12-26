export type ScheduledJobEvent = { scheduledTime: number }

/** Delivery retries run every Worker invocation; slow maintenance remains daily. */
export function scheduledJobPaths(event: ScheduledJobEvent): string[] {
  const paths = ['/api/cron/growth-coach', '/api/cron/supplier-restock-reviews', '/api/cron/delivery-retries']
  const scheduledAt = new Date(event.scheduledTime)
  if (scheduledAt.getUTCHours() === 3 && scheduledAt.getUTCMinutes() === 0) paths.push('/api/cron/sweep')
  return paths
}
