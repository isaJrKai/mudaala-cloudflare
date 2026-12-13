export const GUEST_CATEGORY_INTEREST_KEY = 'mudaala:category-interests:guest'

export type CategoryInterestRecord = {
  category: string
  score: number
  lastSelectedAt: string
}

export function effectiveCategoryInterestScore(
  interest: CategoryInterestRecord,
  now: Date = new Date(),
): number {
  const ageDays = Math.max(0, (now.getTime() - new Date(interest.lastSelectedAt).getTime()) / 86_400_000)
  // Half-life of 30 days: interests adapt instead of becoming permanent.
  return interest.score * Math.pow(0.5, ageDays / 30)
}

/** Require repeated, recent intent before using a category as an explanation. */
export function preferredCategoryFromInterests(
  interests: CategoryInterestRecord[],
  now: Date = new Date(),
): string | null {
  return interests
    .map((interest) => ({
      category: interest.category,
      score: effectiveCategoryInterestScore(interest, now),
      lastSelectedAt: interest.lastSelectedAt,
    }))
    .filter((interest) => interest.score >= 6)
    .sort((a, b) => b.score - a.score || b.lastSelectedAt.localeCompare(a.lastSelectedAt))[0]?.category ?? null
}
