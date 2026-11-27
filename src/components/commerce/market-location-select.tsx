'use client'

import { MapPin } from 'lucide-react'
import { COUNTIES } from '@/lib/constants'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function MarketLocationSelect({
  county,
  onChange,
}: {
  county: string
  onChange: (county: string) => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <MapPin className="size-3.5" aria-hidden />
        Shopping around
      </Label>
      <Select value={county || 'all'} onValueChange={(value) => onChange(value === 'all' ? '' : value)}>
        <SelectTrigger size="sm" className="h-8 min-w-0 w-[150px] bg-background text-xs" aria-label="Choose the district for local product discovery">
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
