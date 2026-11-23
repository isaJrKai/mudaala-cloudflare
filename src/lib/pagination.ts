/** Small opaque keyset cursors shared by history endpoints. Cursors are
 * navigation hints only; every query remains scoped to the authenticated owner. */
export function encodeCursor(parts: string[]): string {
  return btoa(parts.join('\n')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function decodeCursor(value: string, expectedParts: number): string[] | null {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4)
    const parts = atob(padded).split('\n')
    if (parts.length !== expectedParts || parts.some((part) => part.length === 0 || part.length > 256)) return null
    return parts
  } catch {
    return null
  }
}
