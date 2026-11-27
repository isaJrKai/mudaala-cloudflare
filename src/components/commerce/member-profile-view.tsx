'use client'

import { useEffect, useState } from 'react'
import { useAppStore } from '@/lib/store'
import { apiFetch } from '@/lib/client'
import { Button } from '@/components/ui/button'

type MemberProfile = {
  id: string
  name: string
  photoUrl: string | null
  memberSince: string
  shop: { name: string; photoUrl: string | null; href: string } | null
}

function initials(name: string) {
  return name.trim().split(/\\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase() || 'M'
}

export function MemberProfileView({ id }: { id: string }) {
  const navigate = useAppStore((state) => state.navigate)
  const [member, setMember] = useState<MemberProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    apiFetch<{ member: MemberProfile }>(`/api/members/${encodeURIComponent(id)}`)
      .then((result) => {
        if (!cancelled) setMember(result.member)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load this profile.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [id])

  if (loading) return <div className="py-12 text-center text-sm text-muted-foreground" role="status">Loading member profile…</div>
  if (error || !member) return (
    <section className="mx-auto max-w-xl rounded-xl border bg-card p-6 text-center">
      <p className="font-semibold">Profile unavailable</p>
      <p className="mt-1 text-sm text-muted-foreground">{error || 'This member profile is unavailable.'}</p>
      <Button className="mt-4" variant="outline" onClick={() => navigate({ name: 'browse' })}>Back to Explore</Button>
    </section>
  )

  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <button type="button" onClick={() => window.history.back()} className="text-sm text-muted-foreground hover:text-foreground">← Back</button>
      <div className="rounded-xl border bg-card p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <span className="relative inline-flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-lg font-semibold text-muted-foreground">
            {member.photoUrl ? <img src={member.photoUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" /> : initials(member.name)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{member.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Mudaala member since {new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(member.memberSince))}</p>
          </div>
        </div>
        {member.shop ? (
          <div className="mt-7 border-t pt-5">
            <p className="mb-3 text-sm font-medium">Shop</p>
            <a href={member.shop.href} className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-secondary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <span className="relative inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-sm font-semibold text-muted-foreground">
                {member.shop.photoUrl ? <img src={member.shop.photoUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" /> : initials(member.shop.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{member.shop.name}</span>
                <span className="block text-xs text-muted-foreground">Open public shop</span>
              </span>
              <span aria-hidden="true">→</span>
            </a>
          </div>
        ) : <p className="mt-6 border-t pt-5 text-sm text-muted-foreground">This member has not published a public shop.</p>}
      </div>
    </section>
  )
}
