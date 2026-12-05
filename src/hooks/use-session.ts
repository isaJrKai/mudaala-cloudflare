'use client'

// Session state via TanStack Query - invalidated after sign-in/out/register.

import { useEffect } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { apiGet, apiPost, clearSessionToken, notifySessionChanged } from '@/lib/client'
import type { SessionUser } from '@/lib/client'

export function useSession() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['session'],
    queryFn: () => apiGet<{ user: SessionUser | null }>('/api/auth/me'),
    // Admin access is deployment-configured; don't keep a pre-deployment role flag cached.
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })

  // A login/logout in another tab changes the shared browser cookie too. Drop
  // this tab's private query cache before loading the new verified identity.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'mudaala_session_changed') return
      queryClient.clear()
      void queryClient.fetchQuery({
        queryKey: ['session'],
        queryFn: () => apiGet<{ user: SessionUser | null }>('/api/auth/me'),
        staleTime: 0,
      })
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [queryClient])

  return {
    user: query.data?.user ?? null,
    isLoading: query.isLoading,
  }
}

export function useSignOut() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>('/api/auth/logout'),
    onSuccess: () => {
      // Drop the Bearer-channel token too, then wipe every cached query so no
      // signed-in data lingers on screen.
      clearSessionToken()
      queryClient.clear()
      notifySessionChanged(null)
    },
  })
}
