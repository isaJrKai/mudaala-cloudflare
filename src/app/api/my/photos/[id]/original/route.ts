import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { chooseStorage, S3Storage } from '@/lib/storage'

// Seller-only, short-lived access to the clean original. Ownership is checked
// against the seller's listing, shop profile/cover, or showroom references.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return route(async () => {
    const user = await requireSeller('Sign in to access your original photo')
    const { id } = await context.params
    const match = /^([a-f0-9]{16})\.(jpg|png|webp)$/i.exec(id)
    if (!match) throw new ApiError(404, 'Original photo not found')
    const photoId = match[1]!
    const extension = match[2]!.toLowerCase()

    const marker = `/${photoId}.`
    const [listing, profile, showroomItem, variant, supplierItem, collection, showroom] = await Promise.all([
      db.listing.findFirst({
        where: { userId: user.id, photos: { contains: photoId } },
        select: { id: true },
      }),
      db.businessProfile.findFirst({
        where: {
          userId: user.id,
          OR: [
            { photoUrl: { contains: marker } },
            { coverPhotoUrl: { contains: marker } },
          ],
        },
        select: { id: true },
      }),
      db.showroomItem.findFirst({
        where: { userId: user.id, photoUrl: { contains: marker } },
        select: { id: true },
      }),
      db.listingVariant.findFirst({
        where: { listing: { userId: user.id }, photos: { contains: photoId } },
        select: { id: true },
      }),
      db.supplierCatalogueItem.findFirst({
        where: { supplierId: user.id, photos: { contains: photoId } },
        select: { id: true },
      }),
      db.productCollection.findFirst({
        where: { userId: user.id, coverPhotoUrl: { contains: marker } },
        select: { id: true },
      }),
      db.shopShowroom.findFirst({
        where: {
          userId: user.id,
          OR: [
            { logoUrl: { contains: marker } },
            { coverPhotoUrl: { contains: marker } },
            { photos: { contains: photoId } },
          ],
        },
        select: { id: true },
      }),
    ])
    if (!listing && !profile && !showroomItem && !variant && !supplierItem && !collection && !showroom) {
      throw new ApiError(404, 'Original photo not found')
    }

    const storage = chooseStorage()
    if (!(storage instanceof S3Storage)) throw new ApiError(404, 'Original photo not found')
    const signedUrl = await storage.createSignedObjectUrl(
      process.env.STORAGE_ORIGINALS_BUCKET?.trim() || 'mudaala-photo-originals',
      `originals/${photoId}.${extension}`,
      'GET',
      60,
    )
    return jsonOk({ url: signedUrl, expiresIn: 60 })
  })
}
