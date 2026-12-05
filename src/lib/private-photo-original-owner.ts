/** Ownership proof stored on the private object, not inferred from a public URL. */
export function isPrivatePhotoOriginalOwnedBy(
  metadata: Record<string, string | undefined> | undefined,
  ownerId: string,
): boolean {
  if (!ownerId) return false
  const storedOwnerId = metadata?.mudaalaownerid
  return typeof storedOwnerId === 'string' && storedOwnerId.length > 0 && storedOwnerId === ownerId
}
