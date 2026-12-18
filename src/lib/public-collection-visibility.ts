export type PublicCollectionSummary = {
  itemCount: number
}

/**
 * Empty collections are useful while a shop is preparing its catalogue, but
 * they should not be promoted as public shopping destinations until they
 * contain at least one active product.
 */
export function onlyPopulatedPublicCollections<T extends PublicCollectionSummary>(
  collections: readonly T[],
): T[] {
  return collections.filter((collection) => Number.isInteger(collection.itemCount) && collection.itemCount > 0)
}