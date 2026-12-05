import type { QueryClient } from '@tanstack/react-query'
import type { SessionUser } from './client'

/** Replace every cached tenant response before exposing a newly signed-in user. */
export function replaceTenantSession(queryClient: QueryClient, user: SessionUser): void {
  queryClient.clear()
  queryClient.setQueryData(['session'], { user })
}
