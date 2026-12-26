import { createHash, timingSafeEqual } from 'node:crypto'

export function matchesCronSecret(presented: string | null, configured: string | undefined): boolean {
  if (!configured || !presented) return false
  const left = createHash('sha256').update(presented).digest()
  const right = createHash('sha256').update(configured).digest()
  return timingSafeEqual(left, right)
}
