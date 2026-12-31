'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'

type Arm = { impressions: number; opens: number; effectiveImpressions: number; openRate: number | null }
type WindowMetrics = { control: Arm; explore: Arm }
type Snapshot = {
  experiment: {
    name: string
    policyVersion: string
    position: number
    windows: { last7Days: WindowMetrics; last30Days: WindowMetrics }
    daily: Array<{ day: string; control: Arm; explore: Arm }>
  }
  generatedAt: string
  timezone: string
  interpretation: string
}

function number(value: number) {
  return value.toLocaleString()
}
function rate(value: number | null) {
  return value === null ? '-' : `${(value * 100).toFixed(1)}%`
}

function ArmSummary({ label, arm }: { label: string; arm: Arm }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/40 p-4">
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{rate(arm.openRate)}</p>
      <p className="mt-1 text-xs text-muted-foreground">Open rate</p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{number(arm.impressions)} impressions</span>
        <span>{number(arm.opens)} opens</span>
      </div>
    </div>
  )
}

export function DiscoveryExperimentPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/admin/discovery-analytics', { cache: 'no-store' })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.experiment) throw new Error(data?.error ?? 'Could not load Spotlight measurements.')
      setSnapshot(data as Snapshot)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load Spotlight measurements.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const experiment = snapshot?.experiment
  const week = experiment?.windows.last7Days
  const max = Math.max(1, ...(experiment?.daily.flatMap((day) => [day.control.effectiveImpressions, day.explore.effectiveImpressions]) ?? [1]))

  return (
    <section aria-labelledby="discovery-experiment-heading" className="mt-8 scroll-mt-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="discovery-experiment-heading" className="text-base font-semibold">Spotlight experiment</h2>
          <p className="mt-1 text-sm text-muted-foreground">Fifth-card control vs exploration. Aggregate measurements only.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}
          className="press inline-flex h-8 items-center gap-2 rounded-md bg-muted/50 px-3 text-xs font-medium hover:bg-muted disabled:opacity-60">
          {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
          Refresh
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      {loading && !snapshot ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading experiment data...</p>
      ) : experiment && week ? (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ArmSummary label="Control" arm={week.control} />
            <ArmSummary label="Exploration" arm={week.explore} />
          </div>
          <div className="mt-5 rounded-xl bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Daily fifth-card exposure</h3>
              <span className="text-xs text-muted-foreground">Last 7 Kampala days</span>
            </div>
            <div className="mt-4 space-y-3">
              {experiment.daily.map((day) => (
                <div key={day.day} className="grid grid-cols-[5.5rem_1fr] items-center gap-3">
                  <span className="text-xs tabular-nums text-muted-foreground">{day.day.slice(5)}</span>
                  <div className="space-y-1">
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary/70" style={{ width: `${day.control.effectiveImpressions / max * 100}%` }} />
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-foreground/50" style={{ width: `${day.explore.effectiveImpressions / max * 100}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span>Control</span><span>Exploration</span>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            <span>30-day control: {rate(experiment.windows.last30Days.control.openRate)}</span>
            <span>30-day exploration: {rate(experiment.windows.last30Days.explore.openRate)}</span>
            <span>Policy: {experiment.policyVersion}</span>
          </div>
          <p className="mt-3 max-w-3xl text-xs leading-relaxed text-muted-foreground">
            {snapshot?.interpretation} Open rates are directional until each arm has a meaningful sample; compare qualified opens and downstream buyer connections before changing the policy.
          </p>
          <p className="mt-2 text-[11px] text-muted-foreground">Updated {snapshot?.generatedAt ? new Date(snapshot.generatedAt).toLocaleString() : '-'} · Kampala time</p>
        </>
      ) : null}
    </section>
  )
}
