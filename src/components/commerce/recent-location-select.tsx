'use client'

import { COUNTIES } from '@/lib/constants'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function RecentLocationSelect({
  county,
  onChange,
}: {
  county: string
  onChange: (county: string) => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Label className="shrink-0 text-xs text-muted-foreground">Prioritise district</Label>
      <Select value={county || 'all'} onValueChange={(value) => onChange(value === 'all' ? '' : value)}>
        <SelectTrigger size="sm" className="h-8 min-w-0 w-[160px] bg-background text-xs" aria-label="Prioritise a district for recently added products">
          <SelectValue placeholder="All Uganda" />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="all">All Uganda</SelectItem>
          {[...COUNTIES].sort((a, b) => a.localeCompare(b)).map((location) => (
            <SelectItem key={location} value={location}>{location}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
