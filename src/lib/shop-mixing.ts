/**
 * Every shop gets `perTurn` places before any shop gets more. Nothing is
 * removed, each shop keeps its own order. Apply this BEFORE cutting results
 * into pages so one shop cannot dominate the first screen.
 */
export function mixByShop<T>(items: readonly T[], shopId: (item: T) => string, perTurn = 2): T[] {
  const turns: T[][] = []
  const counts = new Map<string, number>()
  const safePerTurn = Math.max(1, Math.trunc(perTurn) || 1)
  for (const item of items) {
    const shop = shopId(item)
    const count = counts.get(shop) ?? 0
    counts.set(shop, count + 1)
    ;(turns[Math.floor(count / safePerTurn)] ??= []).push(item)
  }
  return turns.flat()
}
